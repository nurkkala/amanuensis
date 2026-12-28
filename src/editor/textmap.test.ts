// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { sections } from "../lib/outline";
import { open } from "./markdown/testing";
import { blockText, locate, reviewableBlocks, surroundings } from "./textmap";

const md = `# One {#sec:one}
<!-- intent: start -->

Wrapped text with [see @a, p. 4] and
$x^2$ and a note[^1] and <kbd>K</kbd> ![i](j.png) end.

::: note

Inside.

:::

## Two

[^1]: The note.
`;

describe("text for the AI", () => {
  const e = open(md);
  it("shows inline nodes as their source and wrapped lines as one line", () => {
    const blocks = reviewableBlocks(e.state.doc);
    expect(blocks.map((b) => b.text)).toEqual(["One", "Wrapped text with [see @a, p. 4] and $x^2$ and a note[^1] and <kbd>K</kbd> ![i](j.png) end.", "Inside.", "Two", "The note."]);
  });
  it("maps quotes back to positions", () => {
    const bt = reviewableBlocks(e.state.doc)[1];
    const r = locate(bt, "p. 4] and $x^2$ and a note[^1]")!;
    const slice = e.state.doc.slice(r.from, r.to).content;
    const names: string[] = [];
    slice.forEach((n) => void names.push(n.type.name));
    expect(names.filter((n) => n !== "text")).toEqual(["citation", "inlineMath", "footnoteRef"]);
    expect(blockText(e.state.doc.child(0), 0).text).toBe("One");
    expect(surroundings(e.state.doc, r.from, r.to).inAfter).toBe(" and <kbd>K</kbd> ![i](j.png) end.");
  });
  it("keeps sections and their notes", () => {
    expect(sections(e.state.doc).map((s) => [s.title, s.level, s.intent])).toEqual([["One", 1, "start"], ["Two", 2, ""]]);
  });
});
