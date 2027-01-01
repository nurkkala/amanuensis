// @vitest-environment jsdom
import { afterEach, expect, test } from "vitest";
import { open } from "../editor/markdown/testing";
import { type Proposal, editorRef } from "./app";
import { reviewAnchor } from "./reviewSteps";
import { sections } from "./outline";
import { revisionQueue } from "./revisionQueue";
import { selectionMarkdown } from "./amanuensis";

afterEach(() => {
  editorRef.current?.destroy();
  editorRef.current = null;
});

test("a quote must occur once under the named heading, excluding child sections", () => {
  const editor = (editorRef.current = open(
    "# Opening\n\nThis **key** matters.\n\n## Details\n\nThis key matters.\n\n# Next\n\nAgain. Again.",
  ));
  const { doc } = editor.state;
  const headings = sections(doc);
  const find = (where: string, quote = "This key matters.") => reviewAnchor(doc, headings, where, quote);
  const hit = find("Opening")!;
  expect(doc.textBetween(hit.from, hit.to)).toBe("This key matters.");
  expect(hit.to).toBeLessThan(headings[1].pos);
  expect(find("")).toBeUndefined();
  expect(find("Next")).toBeUndefined();
  expect(find("Next", "Again.")).toBeUndefined();
  expect(find("Next", "Invented.")).toBeUndefined();
  expect(find("Missing", "Again. Again.")).toBeUndefined();
});

test("insertions and deletions stay separate from a nearby unchanged paragraph", () => {
  const editor = (editorRef.current = open("First.\n\nMiddle.\n\nLast."));
  const to = editor.state.doc.content.size;
  const original = selectionMarkdown(editor, 0, to);
  const p = { from: 0, to, original, text: "Middle.\n\nLast.\n\nExtra." } as Proposal;
  const changes = revisionQueue(editor, p);
  expect(changes).toEqual([
    { from: 0, to: editor.state.doc.firstChild!.nodeSize, before: "First.", after: "" },
    { from: to, to, before: "", after: "Extra." },
  ]);
});
