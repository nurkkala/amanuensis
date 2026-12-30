// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, expect, it, vi } from "vitest";
import { buildExtensions } from "../editor/extensions";
import { editorRef } from "./app";
import { openDocument, releaseDocument, sync } from "./saving";

const disk = vi.hoisted(() => ({ text: "# One\n\nWords to keep.\n", saves: [] as string[] }));
vi.mock("./safety-api", () => ({
  safetyApi: {
    load: async () => ({ markdown: disk.text, rev: disk.text }),
    rev: async () => disk.text,
    state: async () => null,
    saveState: async () => {},
    keep: async () => {},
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
