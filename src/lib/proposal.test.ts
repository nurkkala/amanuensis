// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { find, open, typeAfter } from "../editor/markdown/testing";
import { acceptProposal, propose } from "./amanuensis";
import { app, editorRef } from "./app";
import { onEditorTransaction } from "./saving";

vi.hoisted(() => {
  // jsdom has no layout, which scrolling to the cursor asks for.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
vi.mock("./api", async (real) => ({
  ...(await real<typeof import("./api")>()),
  stream: async (_url: string, _body: unknown, on: (e: { type: "text"; text: string }) => void) => on({ type: "text", text: "And so on." }),
}));

const TEXT = "First.\n\nSecond.\n\nThird.\n";
let editor: ReturnType<typeof open>;
beforeEach(() => {
  editor = editorRef.current = open(TEXT);
  editor.on("transaction", ({ transaction }) => onEditorTransaction(transaction));
  editor.commands.setTextSelection(find(editor, "Second.").to);
});
afterEach(() => {
  app.set({ proposal: null, toast: "" });
  editorRef.current = null;
  editor.destroy();
});
const ask = (insertAt?: number) => propose("Continue", "Continue writing", { replace: false, insertAt });
const second = () => find(editor, "Second.").to + 1;

it.each([["First.", " More."], ["Third.", " More."]])("inserts a draft where it was asked for after an edit to “%s”", async (where, typed) => {
  await ask();
  typeAfter(editor, where, typed);
  acceptProposal("insert");
  expect(app.get().proposal).toBeNull();
  expect(editor.getMarkdown()).toBe(TEXT.replace(where, where + typed).replace("Second.", "Second.And so on."));
});

it("inserts a block at its place after blocks are added and removed elsewhere", async () => {
  await ask(second());
  const first = find(editor, "First.");
  editor.commands.deleteRange({ from: first.from - 1, to: first.to + 1 });
  editor.commands.insertContentAt(0, "New one.\n\nNew two.", { contentType: "markdown" });
  acceptProposal("insert");
  expect(editor.getMarkdown()).toBe("New one.\n\nNew two.\n\nSecond.\n\nAnd so on.\n\nThird.\n");
});

it.each([["typed in", () => typeAfter(editor, "Second.", " More.")], ["removed", () => editor.commands.deleteRange({ from: second() - 9, to: second() })]])(
  "leaves the text alone when the paragraph it follows was %s",
  async (_what, edit) => {
    await ask();
    edit();
    const now = editor.getMarkdown();
    acceptProposal("insert");
    expect(editor.getMarkdown()).toBe(now);
    expect(app.get().proposal?.text).toBe("And so on.");
    expect(app.get().toast).toContain("insertion point");
  },
);
