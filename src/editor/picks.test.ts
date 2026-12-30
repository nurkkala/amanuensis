// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { mendLatex } from "../../shared/rewrite";
import { find, open } from "./markdown/testing";
import { clickPick, deletePicked, picked, setPicks } from "./picks";

// jsdom has no layout, and undo scrolls to what it brings back.
const nowhere = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 } as DOMRect;
Range.prototype.getBoundingClientRect = () => nowhere;
Range.prototype.getClientRects = () => [nowhere] as unknown as DOMRectList;

const DOC = "# Title\n\nOne one.\n\nTwo two.\n\n- a\n- b\n\nLast words.";
const alone = { shift: false, add: false };
const add = { shift: false, add: true };
const chosen = (e: ReturnType<typeof open>) => e.state.doc.textBetween(e.state.selection.from, e.state.selection.to, "|");

describe("picking paragraphs", () => {
  it("selects one, a run, and lets go again", () => {
    const e = open(DOC);
    clickPick(e, 1, alone);
    expect(chosen(e)).toBe("One one.");
    clickPick(e, 3, { shift: true, add: false });
    expect(chosen(e)).toMatch(/^One one\.\|Two two\..*a.*b$/);
    clickPick(e, 2, { shift: true, add: false });
    expect(chosen(e)).toBe("One one.|Two two.");
    clickPick(e, 4, alone);
    clickPick(e, 4, alone);
    expect(e.state.selection.empty).toBe(true);
  });
  it("keeps paragraphs apart, and makes one selection when they meet", () => {
    const e = open(DOC);
    clickPick(e, 1, alone);
    clickPick(e, 4, add);
    expect(picked(e.state).apart.map((b) => b.node.textContent)).toEqual(["One one.", "Last words."]);
    expect(e.view.dom.querySelectorAll(".picked")).toHaveLength(2);
    clickPick(e, 4, add);
    clickPick(e, 2, add);
    expect(picked(e.state).apart).toEqual([]);
    expect(chosen(e)).toBe("One one.|Two two.");
  });
  it("goes on from a dragged selection, and ends when the cursor moves or the text changes", () => {
    const e = open(DOC);
    e.commands.setTextSelection(find(e, "One"));
    clickPick(e, 4, add);
    expect(picked(e.state).picks).toEqual([1, 4]);
    e.commands.setTextSelection(3);
    expect(picked(e.state).picks).toEqual([]);
    setPicks(e, [1, 4]);
    e.view.dispatch(e.state.tr.insertText("x", 2));
    expect(picked(e.state).picks).toEqual([]);
  });
  it("deletes them together", () => {
    const e = open(DOC);
    setPicks(e, [1, 4]);
    deletePicked(e);
    expect(e.getMarkdown().trim()).toBe("# Title\n\nTwo two.\n\n- a\n- b");
    e.commands.undo();
    expect(e.getMarkdown().trim()).toBe(DOC);
  });
});

it("mends LaTeX that JSON has eaten", () => {
  expect(mendLatex(JSON.parse('"$\\frac{a}{b} \\beta \\theta \\rho$\\n\\nNext"'))).toBe("$\\frac{a}{b} \\beta \\theta \\rho$\n\nNext");
});
