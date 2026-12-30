// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { Source } from "../../shared/schemas";
import { find, open } from "../editor/markdown/testing";
import { editorRef } from "./app";
import { numberCitations } from "../editor/citation";
import { isCited, isCitedAt } from "./cited";
import { removeCitations } from "./citations";
import { insertCitation } from "./references";
import { onePerPage } from "./sources";

// jsdom has no layout, and citing brings the cursor into view.
const nowhere = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 } as DOMRect;
Range.prototype.getBoundingClientRect = () => nowhere;
Range.prototype.getClientRects = () => [nowhere] as unknown as DOMRectList;

const wiki = "https://en.wikipedia.org/wiki/Concurrent_computing";
const from = (url: string, quote: string, stance: Source["stance"] = "supports"): Source => ({ title: "T", url, quote, stance });

describe("sources", () => {
  it("lists a page once, with all that is quoted from it", () => {
    const pages = onePerPage([from(wiki, "One."), from(`${wiki}#History`, "Two."), from("https://a.org/x", ""), from(wiki, "One.")]);
    expect(pages.map((p) => p.quotes.map((q) => q.text))).toEqual([["One.", "Two."], []]);
  });
  it("says when a page speaks both for and against", () => {
    expect(onePerPage([from(wiki, "a", "context"), from(wiki, "b")])[0]).toMatchObject({ stance: "supports", mixed: false });
    expect(onePerPage([from(wiki, "a"), from(wiki, "b", "contradicts"), from(wiki, "c")])[0]).toMatchObject({ mixed: true });
  });
  it("cites a source once in a spot, and again elsewhere", () => {
    const e = open("Tasks run at once here. And again there.");
    editorRef.current = e;
    const { to } = find(e, "once");
    expect(insertCitation("a", to)).toBe(true);
    expect(insertCitation("b", to)).toBe(true);
    expect(insertCitation("a", to)).toBe(false);
    expect(insertCitation("b", to)).toBe(false);
    expect(insertCitation("a", find(e, "there").to)).toBe(true);
    expect(e.getMarkdown().match(/@a/g)).toHaveLength(2);
    expect(e.getMarkdown().match(/@b/g)).toHaveLength(1);
    editorRef.current = null;
  });
  it("joins citations that stand together, however many", () => {
    const e = open("Tasks run at once. Next one.");
    editorRef.current = e;
    const { to } = find(e, "once.");
    const shown = () => (numberCitations(e.view.dom, []), [...e.view.dom.querySelectorAll(".cite")].map((x) => x.textContent));
    for (const k of ["a", "b", "c"]) insertCitation(k, to);
    expect(e.getMarkdown().match(/\[@[^\]]*\]/g)).toHaveLength(1);
    expect(e.getMarkdown()).toContain("[@a; @b; @c]");
    expect(shown()).toEqual(["[1, 2, 3]"]);
    expect(isCitedAt(e.state.doc, to, { key: "b" })).toBe(true);
    e.commands.undo();
    expect(shown()).toEqual(["[1, 2]"]);
    removeCitations(e, "a");
    expect(shown()).toEqual(["[1]"]);
    expect(isCited(e.state.doc, { key: "a" })).toBe(false);
    editorRef.current = null;
  });
  it("joins them when the words between are deleted, and leaves the rest alone", () => {
    const e = open("One [@a] and [@b, p. 4]. See [@fig:x] [@c] and @d [@a].");
    const before = e.getMarkdown();
    e.commands.insertContentAt(1, "x");
    expect(e.getMarkdown()).toBe(`x${before}`);
    const { from, to } = find(e, " and [".slice(0, 4));
    e.commands.deleteRange({ from, to });
    expect(e.getMarkdown()).toContain("One [@a; @b, p. 4]. See [@fig:x] [@c]");
  });
});
