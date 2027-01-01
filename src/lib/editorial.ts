import type { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { identity, localCandidate } from "../../shared/privacy";
import { reviewableBlocks, type BlockText } from "../editor/textmap";
import { app, documentSignal, toast } from "./app";
import { access, reviewAccess } from "./privacy";
import { createStore, hash } from "./store";
import type { Range } from "./workspace";

type Phase = "waiting" | "reading" | "blocked" | "off" | "paused" | "cancelled" | "done" | "error";
interface Progress {
  phase: Phase;
  scope: string;
  done: number;
  total: number;
  detail: string;
  index?: number;
  manual?: boolean;
}
const idle: Progress = { phase: "off", scope: "Document", done: 0, total: 0, detail: "Watching off" };
export const reviewProgress = createStore<Progress>(idle);
const settled = /[.!?:;)\]"'”’]\s*$/;

type Item = BlockText & { key: string; partial?: boolean };
type Batch = { scope: string; items: Item[]; done: number; resumeWatching: boolean };
type Read = (
  item: Item,
  current: () => Item | undefined,
  signal: AbortSignal,
  fresh: boolean,
  edited: boolean,
) => Promise<void>;

// Identical paragraphs must still be annotated separately. Ordinary insertions
// before a passage leave its key intact.
function indexed(doc: Node): Item[] {
  const occurrences = new Map<string, number>();
  return reviewableBlocks(doc).map((b) => {
    const id = hash(b.type + "\n" + b.text) + "." + b.text.length;
    const occurrence = occurrences.get(id) ?? 0;
    occurrences.set(id, occurrence + 1);
    return { ...b, key: id + "." + occurrence };
  });
}

function within(block: Item, range: Range): Item[] {
  if (block.end <= range.from || range.to <= block.pos) return [];
  const start = block.map.findIndex((pos) => pos >= range.from);
  const end = block.map.findLastIndex((pos) => pos < range.to) + 1;
  if (start < 0 || end <= start) return [];
  if (start === 0 && end === block.text.length) return [block];
  const text = block.text.slice(start, end);
  if (!text.trim()) return [];
  return [
    {
      ...block,
      partial: true,
      pos: block.map[start],
      end: block.map[end - 1] + 1,
      text,
      map: block.map.slice(start, end),
    },
  ];
}

function config() {
  const s = app.get().settings;
  const b = s?.backends.find((b) => b.id === s.roles.watcher);
  const ready = b && (b.kind === "demo" || (localCandidate(b) && identity(b) === access.get().trust));
  return {
    model: b ? hash("editorial-v1:" + identity(b)) : "",
    ready: !!ready,
    reason: !b
      ? "Watcher settings unavailable"
      : !localCandidate(b)
        ? "Choose a local Watcher in Settings"
        : "Confirm local Watcher access",
    mode: s?.offline ? "off" : (s?.watch.mode ?? "off"),
    delay: s?.watch.delayMs ?? 2500,
  };
}

/** Why a review can't start yet, if it can't. */
export function reviewBlocked() {
  const { ready, reason } = config();
  return ready ? undefined : reason;
}

// Only one model request at a time. Recompute priority from the current
// selection between requests, without interrupting work on every cursor move.
export class EditorialQueue {
  private editor?: Editor;
  private doc?: Node;
  private blocks: Item[] = [];
  private initial = new Set<string>();
  private completed = new Set<string>();
  private model = "";
  private batch?: Batch;
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: AbortController;
  private active?: Item;
  private unsubscribe?: () => void;
  private paused = false;
  private changedAt = 0;
  private session?: AbortSignal;

  constructor(
    private read: Read,
    private resetRead: () => void,
  ) {}

  private items() {
    const doc = this.editor!.state.doc;
    if (doc !== this.doc) {
      this.blocks = indexed(doc);
      this.doc = doc;
    }
    return this.blocks;
  }

  attach(editor: Editor) {
    this.detach();
    this.editor = editor;
    this.session = documentSignal();
    this.session.addEventListener("abort", this.detach, { once: true });
    this.initial = new Set(this.items().map((b) => b.key));
    this.changedAt = 0;
    this.paused = false;
    let previous = "";
    const configure = () => {
      const { model, ready, mode } = config();
      const key = JSON.stringify([model, ready, mode]);
      if (previous === key) return;
      previous = key;
      this.stop();
      this.paused = false;
      if (this.model !== model) {
        this.model = model;
        this.resetRead();
        const cache = app.get().reviewCache;
        this.completed = new Set(cache?.model === model ? cache.keys : []);
      }
      this.scan(700);
    };
    let settings = app.get().settings,
      trust = access.get().trust;
    const a = app.subscribe(() => {
      if (settings !== app.get().settings) {
        settings = app.get().settings;
        configure();
      }
    });
    const b = access.subscribe(() => {
      if (trust !== access.get().trust) {
        trust = access.get().trust;
        configure();
      }
    });
    this.unsubscribe = () => {
      a();
      b();
    };
    configure();
  }

  detach = () => {
    this.unsubscribe?.();
    this.session?.removeEventListener("abort", this.detach);
    this.stop();
    this.editor = undefined;
    this.doc = undefined;
    this.blocks = [];
    this.initial.clear();
    this.model = "";
    this.completed.clear();
    reviewProgress.set({ ...idle, index: undefined });
  };

  private stop() {
    clearTimeout(this.timer);
    this.pending?.abort();
    this.pending = undefined;
    this.active = undefined;
    this.batch = undefined;
  }

  pause = () => {
    clearTimeout(this.timer);
    this.pending?.abort();
    this.pending = undefined;
    this.active = undefined;
    this.paused = true;
    reviewProgress.set({ phase: "paused", detail: "Paused", index: undefined });
  };

  cancel = () => {
    this.stop();
    this.paused = true;
    reviewProgress.set({ phase: "cancelled", detail: "Cancelled", index: undefined });
  };

  resume = () => {
    this.paused = false;
    this.scan();
  };

  private save() {
    this.completed = new Set(
      this.items()
        .filter((b) => this.completed.has(b.key))
        .map((b) => b.key),
    );
    app.set({ reviewCache: { model: this.model, keys: [...this.completed].slice(-10000) } });
  }

  /** Paragraphs the current Watcher has not read as they now stand. */
  unreviewed(): Range[] {
    if (!this.editor) return [];
    return this.items()
      .filter((b) => b.type !== "heading" && !this.completed.has(b.key))
      .map((b) => ({ from: b.pos, to: b.end }));
  }

  /** Every paragraph that can be reviewed. */
  reviewable(): Range[] {
    if (!this.editor) return [];
    return this.items()
      .filter((b) => b.type !== "heading")
      .map((b) => ({ from: b.pos, to: b.end }));
  }

  keepReviewed(edit: () => void, mark: (before: string, after: string) => void) {
    const before = this.editor ? this.items() : [];
    edit();
    if (!this.editor) return;
    const after = this.items();
    if (before.length !== after.length) return;
    let changed = false;
    after.forEach((b, i) => {
      if (b.key === before[i].key || !this.completed.has(before[i].key)) return;
      this.completed.add(b.key);
      mark(before[i].text, b.text);
      changed = true;
    });
    if (changed) this.save();
  }

  onEdit() {
    if (!this.editor) return;
    this.changedAt = Date.now();
    if (this.batch) {
      const resume = this.batch.resumeWatching && !this.paused;
      this.stop();
      reviewProgress.set({
        phase: "cancelled",
        detail: "Text changed · request a fresh review",
        index: undefined,
      });
      this.paused = !resume;
      if (resume) this.timer = setTimeout(() => this.scan(), config().delay);
      return;
    }
    if (this.paused) return;
    clearTimeout(this.timer);
    if (!this.pending && config().mode !== "off" && config().ready)
      reviewProgress.set({ phase: "waiting", detail: "Waiting for a pause", index: undefined });
    this.timer = setTimeout(() => {
      if (this.active && !this.items().some((b) => b.key === this.active?.key)) {
        this.stop();
      }
      this.scan();
    }, config().delay);
  }

  onSelection() {
    if (!this.editor || this.paused || this.pending || this.batch || reviewProgress.get().phase !== "waiting")
      return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.scan(), 400);
  }

  now(scope: string, ranges: Range[]) {
    if (!this.editor || this.session?.aborted) return;
    if (!config().ready) {
      reviewAccess();
      return;
    }
    const items = this.items().flatMap((b) => ranges.flatMap((r) => within(b, r)));
    if (!items.length) {
      toast("No reviewable text in this passage.");
      return;
    }
    const resumeWatching = !this.paused && config().mode !== "off";
    this.stop();
    this.paused = false;
    this.batch = { scope, items, done: 0, resumeWatching };
    this.scan();
  }

  private scan(wait = 0) {
    clearTimeout(this.timer);
    const editor = this.editor;
    if (!editor || this.session?.aborted || this.pending || this.paused) return;
    const { ready, mode, reason, delay } = config();
    const batch = this.batch;
    const items = batch?.items ?? this.items().filter((b) => b.type !== "heading");
    const todo = batch ? items.slice(batch.done) : items.filter((b) => !this.completed.has(b.key));
    const progress = {
      scope: batch?.scope ?? "Document",
      manual: !!batch,
      done: items.length - todo.length,
      total: items.length,
      index: undefined,
    };
    if (!batch && mode === "off") return reviewProgress.set({ ...progress, phase: "off", detail: "Watching off" });
    if (!ready) return reviewProgress.set({ ...progress, phase: "blocked", detail: reason });
    if (!todo.length) {
      this.batch = undefined;
      reviewProgress.set({ ...progress, phase: "done", detail: items.length ? "Complete" : "No eligible text" });
      if (batch?.resumeWatching) this.timer = setTimeout(() => this.scan(), 1500);
      else if (batch && mode !== "off") {
        this.paused = true;
        reviewProgress.set({ phase: "paused", detail: "Complete · background paused", manual: false });
      }
      return;
    }
    const { from, to } = editor.state.selection;
    const distance = (b: Item) => Math.max(0, from - b.end, b.pos - to);
    const candidates = todo.filter(
      (b) => batch || this.initial.has(b.key) || mode === "active" || distance(b) > 0 || settled.test(b.text),
    );
    const next = batch
      ? todo[0]
      : candidates.reduce<Item | undefined>(
          (best, b) => (!best || distance(b) < distance(best) ? b : best),
          undefined,
        );
    const remaining = batch ? 0 : Math.max(wait, this.changedAt + delay - Date.now());
    if (!next || remaining > 0) {
      reviewProgress.set({
        ...progress,
        phase: "waiting",
        detail: next ? "Queued" : "Waiting for a finished sentence",
      });
      if (next) this.timer = setTimeout(() => this.scan(), remaining);
      return;
    }
    const index = items.indexOf(next) + 1;
    const excerpt = next.text.replace(/\s+/g, " ").trim().slice(0, 64);
    reviewProgress.set({
      ...progress,
      index,
      phase: "reading",
      detail: "Reading paragraph " + index + " · " + excerpt,
    });
    const ctl = new AbortController();
    this.pending = ctl;
    this.active = next;
    const current = () =>
      batch
        ? editor.state.doc === this.doc
          ? next
          : undefined
        : this.items().find((b) => b.key === next.key && b.text === next.text);
    void this.read(next, current, ctl.signal, !!batch, !batch && !this.initial.has(next.key))
      .then(() => {
        if (ctl.signal.aborted || !current()) return;
        if (!next.partial) {
          this.completed.add(next.key);
          this.save();
        }
        if (batch) batch.done++;
      })
      .catch((err: unknown) => {
        if (ctl.signal.aborted) return;
        this.paused = true;
        reviewProgress.set({ phase: "error", detail: err instanceof Error ? err.message : "Review failed" });
      })
      .finally(() => {
        if (this.pending !== ctl) return;
        this.pending = undefined;
        this.active = undefined;
        if (reviewProgress.get().phase !== "error") this.scan(250);
      });
  }
}
