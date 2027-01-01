// @vitest-environment jsdom
// Typing at every moment of a switch between documents, with a server that answers when told to.
import { Editor } from "@tiptap/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildExtensions } from "../editor/extensions";
import { app, editorRef } from "./app";
import { draftsFor } from "./drafts";
import { deleteDocument, edited, isPlacing, onEditorTransaction, openDocument, releaseDocument, safety, showDocument, sync } from "./saving";

type Call = "load" | "state" | "save" | "saveState";
const server = vi.hoisted(() => ({
  files: {} as Record<string, string>,
  notes: {} as Record<string, { chat: { content: string }[] }>,
  /** Runs while a call is under way, before the server acts on it. */
  during: undefined as ((call: string, id: string) => unknown) | undefined,
  down: false,
}));
vi.mock("./safety-api", () => {
  const at = async (call: Call, id: string) => {
    await Promise.resolve();
    await server.during?.(call, id);
  };
  return {
    safetyApi: {
      load: async (id: string) => {
        await at("load", id);
        if (!(id in server.files)) throw new Error(`There is no ${id}`);
        return { markdown: server.files[id], writers: {}, rev: server.files[id] };
      },
      rev: async (id: string) => server.files[id] ?? null,
      state: async (id: string) => {
        await at("state", id);
        return { state: server.notes[id] ?? null, rev: "" };
      },
      saveState: async (id: string, state: { chat: { content: string }[] }) => {
        await at("saveState", id);
        server.notes[id] = state;
        return { conflict: false, rev: "" };
      },
      keep: async () => ({ id: "1" }),
      save: async (id: string, req: { markdown: string; base: string }) => {
        await at("save", id);
        if (server.down) throw new Error("The server is away");
        if (req.base !== server.files[id]) return { ok: false, conflict: true, markdown: server.files[id], rev: server.files[id], deleted: false };
        server.files[id] = req.markdown;
        return { ok: true, rev: req.markdown };
      },
    },
  };
});
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let editor: Editor;
beforeEach(() => {
  localStorage.clear();
  Object.assign(server, { files: { a: "Text of A.\n", b: "Text of B.\n", c: "Text of C.\n" }, notes: {}, during: undefined, down: false });
  editor = editorRef.current = new Editor({
    extensions: buildExtensions(),
    content: "",
    onUpdate: () => void (isPlacing() || edited()),
    onTransaction: ({ transaction }) => onEditorTransaction(transaction),
  });
});
afterEach(() => {
  server.during = undefined;
  releaseDocument();
  editorRef.current = null;
  editor.destroy();
  vi.restoreAllMocks();
});
const type = (text: string) => editor.view.dispatch(editor.state.tr.insertText(text, 1));
const say = (content: string) => app.set((s) => ({ chat: [...s.chat, { id: content, role: "user" as const, content }] }));
const settle = () => vi.waitFor(() => expect(draftsFor("a")).toEqual([]));

it.each([["save", "a"], ["saveState", "a"], ["load", "b"], ["state", "b"]])("keeps what is typed during %s of %s in the document on screen", async (call, id) => {
  await openDocument(editor, "a");
  type("One. ");
  say("A question");
  let typed = false;
  server.during = (c, i) => {
    if (c !== call || i !== id || typed) return;
    typed = true;
    type("Two. ");
    say("Another question");
  };
  expect(await openDocument(editor, "b")).toBe(true);
  expect(typed).toBe(true);
  expect(editor.getMarkdown()).toBe("Text of B.\n");
  await settle();
  expect(server.files).toMatchObject({ a: "Two. One. Text of A.\n", b: "Text of B.\n" });
  await vi.waitFor(() => expect(server.notes.a.chat.map((m) => m.content)).toEqual(["A question", "Another question"]));
  expect(app.get().chat).toEqual([]);
  // And what is typed from now on belongs to B.
  type("Three. ");
  await sync.flush();
  expect(server.files).toMatchObject({ a: "Two. One. Text of A.\n", b: "Three. Text of B.\n" });
});

it("keeps what was typed last as a draft when it can't be saved", async () => {
  await openDocument(editor, "a");
  server.during = (call, id) => {
    if (call !== "load" || id !== "b") return;
    server.down = true;
    type("Last words. ");
  };
  await openDocument(editor, "b");
  expect(draftsFor("a").map((d) => d.markdown)).toEqual(["Last words. Text of A.\n"]);
  // Let the last save, sent in the background, fail.
  await new Promise((done) => setTimeout(done));
  server.during = undefined;
  server.down = false;
  await openDocument(editor, "a");
  expect(safety.get().recovery?.markdown).toBe("Last words. Text of A.\n");
});

it("has the last words in the file when the document is opened again at once", async () => {
  await openDocument(editor, "a");
  server.during = (call, id) => void (call === "load" && id === "b" && type("Last words. "));
  await openDocument(editor, "b");
  server.during = undefined;
  await openDocument(editor, "a");
  expect(editor.getMarkdown()).toBe("Last words. Text of A.\n");
  expect(safety.get().recovery).toBeNull();
});

it("doesn't let go of text that the browser can't keep until it is saved", async () => {
  await openDocument(editor, "a");
  let once = true;
  server.during = (call, id) => {
    if (call !== "load" || id !== "b" || !once) return;
    once = false;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    type("Precious. ");
  };
  await openDocument(editor, "b");
  expect(server.files.a).toBe("Precious. Text of A.\n");
  expect(editor.getMarkdown()).toBe("Text of B.\n");
});

it("keeps the document open when the next one can't be read", async () => {
  await openDocument(editor, "a");
  server.during = (call, id) => void (id === "missing" && call === "load" && type("Still here. "));
  await expect(openDocument(editor, "missing")).rejects.toThrow("There is no missing");
  expect(sync.id).toBe("a");
  await sync.flush();
  expect(server.files.a).toBe("Still here. Text of A.\n");
});

it("includes what is typed while the open document is read again", async () => {
  await openDocument(editor, "a");
  let once = true;
  server.during = (call) => {
    if (call !== "load" || !once) return;
    once = false;
    type("Meanwhile. ");
  };
  await openDocument(editor, "a");
  expect(editor.getMarkdown()).toBe("Meanwhile. Text of A.\n");
  expect(server.files.a).toBe("Meanwhile. Text of A.\n");
  expect(safety.get().recovery).toBeNull();
});

it("shows the last document asked for, whatever order the answers come in", async () => {
  await openDocument(editor, "a");
  type("One. ");
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  server.during = (call, id) => (call === "load" && id === "b" ? held : undefined);
  const b = openDocument(editor, "b");
  const c = openDocument(editor, "c");
  expect(await c).toBe(true);
  release();
  expect(await b).toBe(false);
  expect(sync.id).toBe("c");
  expect(editor.getMarkdown()).toBe("Text of C.\n");
  expect(server.files.a).toBe("One. Text of A.\n");
});

it("stays with the first document, still watched, when it is asked for again before the next one opens", async () => {
  const { watcher } = await import("./amanuensis");
  await showDocument(editor, "a");
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  server.during = (call, id) => (call === "load" && id === "b" ? held : undefined);
  const b = showDocument(editor, "b");
  await vi.waitFor(() => expect(sync.id).toBe("a"));
  type("One. ");
  const attach = vi.spyOn(watcher, "attach");
  expect(await showDocument(editor, "a")).toBe(true);
  expect(attach).toHaveBeenCalledWith(editor);
  release();
  expect(await b).toBe(false);
  expect(editor.getMarkdown()).toBe("One. Text of A.\n");
  type("Two. ");
  await sync.flush();
  expect(server.files).toMatchObject({ a: "Two. One. Text of A.\n", b: "Text of B.\n" });
});

it("still opens the next document when the one on screen is moved to the trash meanwhile", async () => {
  await openDocument(editor, "a");
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  server.during = (call, id) => (call === "load" && id === "b" ? held : undefined);
  const b = openDocument(editor, "b");
  await deleteDocument("a", async (id) => void delete server.files[id]);
  expect(sync.id).toBeNull();
  release();
  expect(await b).toBe(true);
  expect(sync.id).toBe("b");
  expect(server.files).not.toHaveProperty("a");
});
