// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildExtensions } from "../editor/extensions";
import { app, editorRef } from "./app";
import { closeRaw, currentMarkdown, edited, openRaw, raw, releaseDocument, openDocument, shownRaw, sync, typeRaw } from "./saving";

const disk = vi.hoisted(() => ({ text: "# One\n\nWords to keep.\n", saves: [] as string[], kept: [] as string[] }));
vi.mock("./safety-api", () => ({
  safetyApi: {
    load: async () => ({ markdown: disk.text, writers: {}, rev: disk.text }),
    rev: async () => disk.text,
    state: async () => null,
    saveState: async () => {},
    keep: async (_id: string, _kind: string, text: string) => void disk.kept.push(text),
    save: async (_id: string, req: { markdown: string }) => {
      disk.saves.push(req.markdown);
      disk.text = req.markdown;
      return { ok: true, rev: disk.text };
    },
  },
}));
// jsdom has no layout.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

const made: Editor[] = [];
function mount() {
  const editor = new Editor({ extensions: buildExtensions(), content: "" });
  made.push(editor);
  return (editorRef.current = editor);
}
afterEach(() => {
  sync.stop();
  editorRef.current = null;
  for (const e of made.splice(0)) e.destroy();
});

it("never saves a new, empty editor over the document that the last one had open", async () => {
  const first = mount();
  await openDocument(first, "doc");
  first.commands.insertContentAt(first.state.doc.content.size - 1, " And an edit.");
  releaseDocument();
  editorRef.current = null;

  const second = mount();
  await sync.flush();
  expect(sync.id).toBeNull();
  expect(await openDocument(second, "doc")).toBe(true);
  expect(second.getText()).toContain("Words to keep. And an edit.");
  await sync.flush();
  expect(disk.saves).toHaveLength(1);
  expect(disk.text).toContain("Words to keep. And an edit.");
});

it("does not take focus from a question started while a document opens", async () => {
  const editor = mount();
  const question = document.createElement("textarea");
  document.body.appendChild(question);
  try {
    await openDocument(editor, "doc");
    question.focus();
    await new Promise(requestAnimationFrame);
    expect(document.activeElement).toBe(question);
  } finally {
    question.remove();
  }
});

describe("editing the Markdown itself", () => {
  const start = async (text: string) => {
    disk.text = text;
    disk.saves = [];
    disk.kept = [];
    const e = mount();
    await openDocument(e, "doc");
    openRaw();
    return e;
  };
  const FILE = "---\ntitle: T\nauthor: Someone # kept\n---\n\n# One\n\n*  odd   spacing\n\nText.\n";

  it("saves what is typed, to the letter, and hands it to the editor in one step", async () => {
    const e = await start(FILE);
    expect(currentMarkdown()).toBe(FILE);
    expect(sync.dirty()).toBe(false);
    const typed = `${FILE.replace("title: T", "title:   'New'")}\n\n\n+ a\n+   b   \n`;
    typeRaw(typed);
    await sync.flush();
    expect(disk.text).toBe(typed);
    expect(e.getText()).not.toContain("odd spacing\n\nb"); // the editor waits
    closeRaw();
    expect(raw.get().text).toBeNull();
    expect(app.get().meta.title).toBe("New");
    expect(e.getText()).toContain("b");
    expect(sync.dirty()).toBe(false);
    await sync.flush();
    expect(disk.saves).toEqual([typed]);
    e.commands.undo();
    expect(e.getMarkdown().trim()).toBe(FILE.slice(FILE.indexOf("# One")).trim());
  });
  it("changes nothing when nothing is typed", async () => {
    const e = await start("\ufeff# A\r\n\r\nb\r\n");
    const { doc } = e.state;
    expect(shownRaw(raw.get().text!)).toBe("# A\n\nb\n");
    closeRaw();
    await sync.flush();
    expect(disk.saves).toEqual([]);
    expect(e.state.doc).toBe(doc);
  });
  it("keeps Windows line endings", async () => {
    await start("\ufeff# A\r\n\r\nb\r\n");
    typeRaw("# A\n\nb\nc\n");
    await sync.flush();
    expect(disk.text).toBe("\ufeff# A\r\n\r\nb\r\nc\r\n");
  });
  it("is saved when the document is left or the page is rebuilt", async () => {
    await start("# A\n");
    typeRaw("# A\n\nLast words\n");
    releaseDocument();
    expect(raw.get().text).toBeNull();
    await openDocument(mount(), "doc");
    expect(disk.text).toBe("# A\n\nLast words\n");
    openRaw();
    typeRaw("# A\n\nMore\n");
    await openDocument(editorRef.current!, "other");
    expect(disk.saves.at(-1)).toBe("# A\n\nMore\n");
    expect(raw.get().text).toBeNull();
  });
  it("shows a change made elsewhere", async () => {
    await start("# A\n");
    disk.text = "# B\n";
    await sync.check();
    expect(raw.get().text).toBe("# B\n");
    expect(sync.dirty()).toBe(false);
  });
  it("takes in a late change to the editor, or keeps it in the history if there are edits", async () => {
    const e = await start("# A\n\nb\n");
    e.commands.insertContentAt(1, "Late ");
    edited();
    expect(raw.get().text).toBe("# Late A\n\nb\n");
    typeRaw("# Mine\n");
    e.commands.insertContentAt(1, "Too ");
    edited();
    expect(raw.get().text).toBe("# Mine\n");
    expect(disk.kept.at(-1)).toContain("Too Late A");
    await sync.flush();
    expect(disk.text).toBe("# Mine\n");
  });
});

it("keeps a conflict draft across A → B → A and a clean flush", async () => {
  const { safetyApi } = await import("./safety-api");
  const { draftsFor, dropDraft } = await import("./drafts");
  const { safety } = await import("./saving");
  const e = mount();
  disk.text = "Original";
  await openDocument(e, "a");
  e.commands.insertContentAt(1, "Mine ");
  vi.spyOn(safetyApi, "save").mockResolvedValueOnce({ ok: false, conflict: true, markdown: "Outside", rev: "other", deleted: false });
  disk.text = "Outside";
  await openDocument(e, "b");
  await openDocument(e, "a");
  expect(safety.get().recovery?.markdown).toContain("Mine");
  await sync.flush();
  expect(draftsFor("a")[0].markdown).toContain("Mine");
  dropDraft(draftsFor("a")[0]);
  vi.restoreAllMocks();
});

it("keeps what was typed since in the history when a draft is restored", async () => {
  const { draftsFor, putDraft } = await import("./drafts");
  const { safety, useDraft } = await import("./saving");
  disk.text = "On file\n";
  disk.kept = [];
  putDraft({ docId: "doc", session: "before", markdown: "Recovered\n", base: "old", seq: 9, at: Date.now() });
  const e = mount();
  await openDocument(e, "doc");
  e.commands.insertContentAt(1, "Typed since. ");
  const { safetyApi } = await import("./safety-api");
  // And still typing while the version is stored.
  const keep = vi.spyOn(safetyApi, "keep").mockImplementationOnce(async () => {
    e.commands.insertContentAt(1, "Even now. ");
    return { id: "1" };
  });
  await useDraft(safety.get().recovery!);
  expect(disk.text).toBe("Recovered\n");
  expect(disk.kept).toContain("Even now. Typed since. On file\n");
  expect(draftsFor("doc")).toEqual([]);
  keep.mockRestore();
});
