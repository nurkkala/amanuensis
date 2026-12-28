import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SaveRequest, SaveResult } from "../../shared/safety";
import { AUTOSAVE, DocSync, type SaveState } from "./docsync";
import { landed } from "./drafts";

/** A file with the server's rules, a text box, and the wire between them. */
function desk(text = "start") {
  const w = {
    file: text as string | null,
    editor: text,
    down: false,
    /** When set, saves wait here until released. */
    gate: null as Promise<void> | null,
    puts: [] as SaveRequest[],
    kept: [] as string[],
    draft: null as { markdown: string; seq: number } | null,
    states: [] as SaveState[],
    loseReply: false,
  };
  const rev = (t: string | null) => (t === null ? null : `r:${t}`);
  const sync = new DocSync({
    session: "me",
    content: () => w.editor,
    async put(_id, req): Promise<SaveResult> {
      w.puts.push(req);
      if (w.gate) await w.gate;
      if (w.down) throw new Error("down");
      if (w.file !== req.markdown && req.base !== rev(w.file)) return { ok: false, conflict: true, deleted: w.file === null, markdown: w.file ?? "", rev: rev(w.file) };
      if (req.keep && w.file !== null) w.kept.push(w.file);
      w.file = req.markdown;
      if (w.loseReply) throw new Error("lost");
      return { ok: true, rev: rev(w.file)!, savedAt: 0 };
    },
    rev: async () => rev(w.file),
    load: async () => ({ markdown: w.file!, rev: rev(w.file)! }),
    onState: (s) => w.states.push(s),
    onConflict: () => {},
    onError: () => {},
    apply: (m) => void (w.editor = m),
    draft: (_id, d) => void (w.draft = d),
    keepOwn: async (_id, m) => void w.kept.push(m),
  });
  sync.begin("doc", rev(text)!);
  const type = (t: string) => {
    w.editor = t;
    sync.edited();
  };
  return { w, sync, type };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const pause = (ms = AUTOSAVE + 10) => vi.advanceTimersByTimeAsync(ms);

describe("saving", () => {
  it("writes nothing when nothing was edited", async () => {
    const { w, sync, type } = desk();
    expect(await sync.flush()).toBe(true);
    type("changed");
    type("start"); // undone
    await pause();
    expect(w.puts).toEqual([]);
    expect(sync.state).toBe("saved");
  });

  it("saves what was typed while a save was on its way, without a false conflict", async () => {
    const { w, sync, type } = desk();
    let open = () => {};
    w.gate = new Promise<void>((r) => (open = r));
    type("one");
    await pause();
    type("one two");
    await sync.check(); // must not look while saving
    open();
    w.gate = null;
    await pause(1);
    expect(sync.state).toBe("dirty");
    await pause();
    expect(w.file).toBe("one two");
    expect(sync.conflict).toBeNull();
    expect(sync.state).toBe("saved");
  });

  it("flush waits for the latest text", async () => {
    const { w, sync, type } = desk();
    let open = () => {};
    w.gate = new Promise<void>((r) => (open = r));
    type("one");
    await pause();
    type("two");
    const done = sync.flush();
    open();
    w.gate = null;
    expect(await done).toBe(true);
    expect(w.file).toBe("two");
  });

  it("keeps trying after a failure, stays unsaved, and keeps a draft", async () => {
    const { w, sync, type } = desk();
    w.down = true;
    type("precious");
    await pause();
    expect(sync.state).toBe("error");
    expect(w.draft?.markdown).toBe("precious");
    type("precious words");
    await pause(100);
    expect(sync.state).toBe("error");
    w.down = false;
    await pause(2100);
    expect(w.file).toBe("precious words");
    expect(sync.state).toBe("saved");
    expect(w.draft).toBeNull();
  });

  it("isn't confused by a save that worked but whose answer was lost", async () => {
    const { w, sync, type } = desk();
    w.loseReply = true;
    type("one");
    await pause();
    w.loseReply = false;
    type("one two");
    await pause(2100);
    expect(sync.conflict).toBeNull();
    expect(w.file).toBe("one two");
  });
});

describe("changes made elsewhere", () => {
  it("shows them quietly when there's nothing unsaved, keeping the old text", async () => {
    const { w, sync } = desk();
    w.file = "outside";
    await sync.check();
    expect(w.editor).toBe("outside");
    expect(w.kept).toEqual(["start"]);
    expect(sync.state).toBe("saved");
    await pause();
    expect(w.puts).toEqual([]);
  });

  it("never overwrites them: not by autosave, retry, flush or leaving", async () => {
    const { w, sync, type } = desk();
    w.file = "outside";
    type("mine");
    await pause();
    expect(sync.conflict?.markdown).toBe("outside");
    const sent = w.puts.length;
    type("mine, more");
    await pause(60_000);
    sync.retry();
    expect(await sync.flush()).toBe(false);
    expect(sync.leaving()).toBeNull();
    expect(w.puts.length).toBe(sent);
    expect(w.file).toBe("outside");
    expect(w.draft?.markdown).toBe("mine, more");
  });

  it("notices a conflict before saving, and its draft isn't taken for saved", async () => {
    const { w, sync, type } = desk();
    type("saved once");
    await pause();
    const accepted = w.puts.at(-1)!.seq!;
    w.file = "outside";
    type("mine");
    await sync.check();
    expect(sync.state).toBe("conflict");
    expect(landed({ docId: "doc", session: "me", base: null, at: 0, ...w.draft! }, { markdown: "outside", writers: { me: accepted } })).toBe(false);
  });

  it("keep mine puts theirs in the history; use theirs puts mine there", async () => {
    const a = desk();
    a.w.file = "theirs";
    a.type("mine");
    await pause();
    expect(await a.sync.keepMine()).toBe(true);
    expect([a.w.file, a.w.kept, a.sync.state]).toEqual(["mine", ["theirs"], "saved"]);

    const b = desk();
    b.w.file = "theirs";
    b.type("mine");
    await pause();
    const kept: string[] = [];
    expect(await b.sync.useTheirs(async (m) => kept.push(m))).toBe(true);
    expect([b.w.file, b.w.editor, kept, b.sync.state]).toEqual(["theirs", "theirs", ["mine"], "saved"]);
  });

  it("doesn't discard mine if it couldn't be kept first", async () => {
    const { w, sync, type } = desk();
    w.file = "theirs";
    type("mine");
    await pause();
    expect(await sync.useTheirs(async () => Promise.reject(new Error("full")))).toBe(false);
    expect(w.editor).toBe("mine");
    expect(sync.conflict).not.toBeNull();
  });

  it("asks again if the file changes while the author decides", async () => {
    const { w, sync, type } = desk();
    w.file = "theirs";
    type("mine");
    await pause();
    w.file = "theirs, newer";
    expect(await sync.keepMine()).toBe(false);
    expect(sync.conflict?.markdown).toBe("theirs, newer");
    expect(w.file).toBe("theirs, newer");
  });

  it("resumes when the outside change is undone", async () => {
    const { w, sync, type } = desk();
    w.file = "theirs";
    type("mine");
    await pause();
    w.file = "start";
    await sync.check();
    expect(sync.conflict).toBeNull();
    await pause();
    expect(w.file).toBe("mine");
  });

  it("tells a deleted file from one being replaced", async () => {
    const { w, sync } = desk();
    w.file = null;
    await sync.check();
    expect(sync.conflict).toBeNull();
    await sync.check();
    expect(sync.conflict?.deleted).toBe(true);
    expect(await sync.keepMine()).toBe(true);
    expect(w.file).toBe("start");
  });
});

describe("leaving", () => {
  it("sends the last text once, with a draft until it's confirmed", async () => {
    const { w, sync, type } = desk();
    type("last words");
    const send = sync.leaving();
    expect(send?.req.markdown).toBe("last words");
    expect(sync.leaving()).toBeNull();
    expect(landed({ docId: "doc", session: "me", base: null, at: 0, ...w.draft! }, { markdown: "later edit", writers: { me: send!.req.seq! } })).toBe(true);
  });

  it("a deleted document's pending save never runs", async () => {
    const { w, sync, type } = desk();
    type("x");
    sync.stop();
    await pause(60_000);
    expect(w.puts).toEqual([]);
  });
});
