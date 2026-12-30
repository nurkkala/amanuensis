// Keeping the open document and its file in step. It knows nothing of the editor or the
// screen, so the rules that protect the author's writing can be tested on their own:
//  - one save at a time, each naming the revision it started from;
//  - a save the server refuses never turns into an overwrite: nothing more is written
//    until the author chooses;
//  - failed saves are tried again, and the document stays visibly unsaved meanwhile.
import type { SaveRequest, SaveResult } from "../../shared/safety";

export type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";

export interface Theirs {
  markdown: string;
  rev: string | null;
  /** The file is gone rather than changed. */
  deleted: boolean;
}

export interface SyncDeps {
  session: string;
  /** The document as it stands in the editor. */
  content(): string;
  put(id: string, req: SaveRequest): Promise<SaveResult>;
  /** The file's revision now; null if there's no such file. */
  rev(id: string): Promise<string | null>;
  load(id: string): Promise<{ markdown: string; rev: string }>;
  onState(state: SaveState): void;
  onConflict(theirs: Theirs | null): void;
  onError(err: unknown): void;
  /** The file changed elsewhere and there's nothing unsaved here: show the new text. */
  apply(markdown: string): void;
  /** Keep what isn't saved somewhere that survives the page; null when there's nothing to keep. */
  draft(id: string, draft: { markdown: string; base: string | null; seq: number } | null): void;
  /** Keep the text on screen as a version before it is replaced by an outside change. */
  keepOwn(id: string, markdown: string): Promise<unknown>;
}

export const AUTOSAVE = 1200;
const RETRY = [2000, 4000, 8000, 15_000, 30_000];

export class DocSync {
  id: string | null = null;
  rev: string | null = null;
  conflict: Theirs | null = null;
  state: SaveState = "saved";
  /** What content() gave when the editor and the file last agreed. */
  private baseline = "";
  private epoch = 0;
  private seq = 0;
  /** Saves sent but not acknowledged: finding one of them in the file is not a conflict. */
  private sent: string[] = [];
  private failures = 0;
  private missing = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<boolean> | null = null;
  private insist = false;
  /** The text last sent by leaving(), so that closing a page sends it once. */
  private parting: string | null = null;
  private paused = false;
  private checking = false;

  constructor(private deps: SyncDeps) {}

  /** A document has just been put in the editor. */
  begin(id: string, rev: string) {
    this.stop();
    this.id = id;
    this.synced(rev, this.deps.content());
    this.set("saved");
  }

  /** Forget the document without saving it (it was deleted, or its draft has been kept). */
  stop() {
    this.epoch++;
    clearTimeout(this.timer);
    this.id = null;
    this.rev = null;
    this.sent = [];
    this.failures = 0;
    this.missing = 0;
    this.paused = false;
    this.insist = false;
    if (this.conflict) this.setConflict(null);
  }

  /** Stop saving for a moment, e.g. while the document is being moved to the trash. */
  pause(on: boolean) {
    this.paused = on;
    clearTimeout(this.timer);
    if (!on && this.dirty()) this.edited();
  }

  dirty() {
    return this.id !== null && this.deps.content() !== this.baseline;
  }

  edited() {
    if (!this.id) return;
    if (!this.conflict && this.state !== "error" && this.state !== "saving") this.set("dirty");
    // After a failed save keep to the retry schedule rather than trying on every pause.
    if (this.state === "error") return;
    this.schedule(AUTOSAVE);
  }

  /** Read the document in another form, where the same text may be written a little differently. That alone is no edit. */
  reread(work: () => void) {
    const clean = this.id !== null && !this.dirty();
    work();
    if (clean) this.baseline = this.deps.content();
    else if (this.dirty()) this.edited();
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    if (!this.paused) this.timer = setTimeout(() => void this.run(), ms);
  }

  /** Save now. True once everything typed so far is in the file. */
  async flush(): Promise<boolean> {
    if (!this.id) return true;
    this.insist = true;
    return this.run();
  }

  private run(): Promise<boolean> {
    clearTimeout(this.timer);
    this.running ??= this.save().finally(() => {
      this.running = null;
      this.insist = false;
    });
    return this.running;
  }

  private async save(): Promise<boolean> {
    const { id, epoch } = this;
    if (!id) return true;
    for (;;) {
      if (this.paused) return false;
      const markdown = this.deps.content();
      if (this.conflict) {
        this.keepDraft(markdown);
        return false;
      }
      if (markdown === this.baseline) {
        this.deps.draft(id, null);
        this.set("saved");
        return true;
      }
      this.set("saving");
      this.sent = [...this.sent.slice(-4), markdown];
      let result: SaveResult;
      try {
        result = await this.deps.put(id, { markdown, base: this.rev, session: this.deps.session, seq: ++this.seq });
      } catch (err) {
        if (epoch !== this.epoch) return false;
        this.failed(err);
        return false;
      }
      if (epoch !== this.epoch) return false;
      if (result.ok) {
        this.synced(result.rev, markdown);
      } else if (!result.deleted && this.sent.includes(result.markdown)) {
        // An earlier save of ours got through though we never heard so.
        this.synced(result.rev!, result.markdown);
        continue;
      } else {
        this.setConflict({ markdown: result.markdown, rev: result.rev, deleted: result.deleted });
        this.keepDraft(this.deps.content());
        return false;
      }
      if (this.deps.content() !== this.baseline && !this.insist) {
        this.set("dirty");
        this.schedule(AUTOSAVE);
        return false;
      }
    }
  }

  private synced(rev: string, baseline: string) {
    this.rev = rev;
    this.baseline = baseline;
    this.parting = null;
    this.sent = [];
    this.failures = 0;
    this.missing = 0;
  }

  private failed(err: unknown) {
    this.set("error");
    this.keepDraft(this.deps.content());
    this.deps.onError(err);
    this.schedule(RETRY[Math.min(this.failures++, RETRY.length - 1)]);
  }

  /** Try again at once, e.g. when the connection is back. */
  retry() {
    if (this.state === "error") void this.run();
  }

  /** Numbered after every save so far, so it can't be mistaken for one that was accepted. */
  private keepDraft(markdown: string, seq = this.seq + 1) {
    if (this.id) this.deps.draft(this.id, { markdown, base: this.rev, seq });
  }

  /**
   * The page may be about to go away: there's no time to wait for answers. Returns the save
   * to send, or null if there's nothing unsaved. The draft stays until a save is confirmed.
   */
  leaving(): { id: string; req: SaveRequest } | null {
    if (!this.id || this.paused || !this.dirty()) return null;
    const markdown = this.deps.content();
    if (markdown === this.parting) return null;
    this.parting = markdown;
    this.keepDraft(markdown, ++this.seq);
    if (this.conflict) return null;
    this.sent = [...this.sent.slice(-4), markdown];
    return { id: this.id, req: { markdown, base: this.rev, session: this.deps.session, seq: this.seq } };
  }

  /** Has the file changed behind our back? Cheap to call often. */
  async check(): Promise<void> {
    const { id, epoch } = this;
    if (!id || this.checking || this.running || this.paused) return;
    this.checking = true;
    try {
      // A save that starts or finishes while we look makes what we saw out of date.
      const seq = this.seq;
      const stale = () => epoch !== this.epoch || seq !== this.seq || this.running !== null || this.paused;
      const rev = await this.deps.rev(id);
      if (stale()) return;
      if (rev === null) {
        // Some editors save by removing and re-creating the file: look twice.
        if (++this.missing >= 2 && !this.conflict?.deleted) {
          clearTimeout(this.timer);
          this.setConflict({ markdown: "", rev: null, deleted: true });
          this.keepDraft(this.deps.content());
        }
        return;
      }
      this.missing = 0;
      if (rev === (this.conflict ? this.conflict.rev : this.rev)) return;
      if (rev === this.rev) {
        // Changed and then changed back: our edits apply after all.
        this.setConflict(null);
        this.set("dirty");
        this.edited();
        return;
      }
      const theirs = await this.deps.load(id);
      if (stale()) return;
      if (theirs.rev === this.rev) return;
      if (this.sent.includes(theirs.markdown)) {
        this.synced(theirs.rev, theirs.markdown);
        if (this.conflict) this.setConflict(null);
        if (this.dirty()) this.edited();
        else this.set("saved");
        return;
      }
      if (this.conflict || this.dirty()) {
        const mine = this.deps.content();
        if (mine === theirs.markdown) return this.settle(theirs.rev);
        clearTimeout(this.timer);
        this.setConflict({ ...theirs, deleted: false });
        this.keepDraft(mine);
        return;
      }
      const mine = this.deps.content();
      await this.deps.keepOwn(id, mine).catch(() => {});
      if (stale() || this.dirty()) return; // typed meanwhile: the next look decides
      this.adopt(theirs.markdown, theirs.rev);
    } catch {
      /* the server is away; a save will say so if there's anything to lose */
    } finally {
      this.checking = false;
    }
  }

  /** Show text that is already in the file. */
  adopt(markdown: string, rev: string) {
    if (!this.id) return;
    this.deps.apply(markdown);
    this.settle(rev);
  }

  private settle(rev: string) {
    clearTimeout(this.timer);
    this.synced(rev, this.deps.content());
    if (this.conflict) this.setConflict(null);
    this.deps.draft(this.id!, null);
    this.set("saved");
  }

  /** Put this tab's text in the file; the other version goes into the history. */
  async keepMine(): Promise<boolean> {
    const { id, epoch, conflict } = this;
    if (!id || !conflict) return true;
    const markdown = this.deps.content();
    this.set("saving");
    this.sent = [...this.sent.slice(-4), markdown];
    try {
      const result = await this.deps.put(id, { markdown, base: conflict.rev, session: this.deps.session, seq: ++this.seq, keep: "theirs" });
      if (epoch !== this.epoch) return false;
      if (!result.ok) {
        this.setConflict({ markdown: result.markdown, rev: result.rev, deleted: result.deleted });
        return false;
      }
      this.synced(result.rev, markdown);
      this.setConflict(null);
      this.deps.draft(id, null);
      this.set("saved");
      if (this.dirty()) this.edited();
      return true;
    } catch (err) {
      if (epoch !== this.epoch) return false;
      this.set("conflict");
      this.deps.onError(err);
      return false;
    }
  }

  /** Show the file's text; `keep` must first put this tab's version in the history. */
  async useTheirs(keep: (mine: string) => Promise<unknown>): Promise<boolean> {
    const { id, epoch } = this;
    if (!id || !this.conflict) return true;
    try {
      for (;;) {
        const mine = this.deps.content();
        await keep(mine);
        const theirs = await this.deps.load(id);
        if (epoch !== this.epoch) return false;
        if (this.deps.content() !== mine) continue; // typed meanwhile: keep that too
        this.adopt(theirs.markdown, theirs.rev);
        return true;
      }
    } catch (err) {
      if (epoch === this.epoch) this.deps.onError(err);
      return false;
    }
  }

  /** Numbers for a save made on the document's behalf elsewhere, such as restoring a version. */
  ticket() {
    return { base: this.rev ?? "", session: this.deps.session, seq: ++this.seq };
  }

  private setConflict(c: Theirs | null) {
    this.conflict = c;
    this.deps.onConflict(c);
    if (c) this.set("conflict");
  }

  private set(state: SaveState) {
    this.state = state;
    this.deps.onState(state);
  }
}
