// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertFits, roughTokens } from "../../server/backends/context";
import { followUpPrompt } from "../../server/prompts/rewrite";
import type { Annotation } from "../editor/annotations";
import { annoState, dispatchAnno } from "../editor/annotations";
import { trimNext } from "../editor/textmap";
import { picked, pickedRuns, pickSection, sectionBlocks, tickBlocks } from "../editor/picks";
import { open as openEditor } from "../editor/markdown/testing";
import { canShift, deleteRuns, moveRuns, sections, shiftSections } from "./outline";
import { acceptProposal, closeProposal, combineSections, editProposal, findElsewhere, keepElsewhere, replyToNote, showVersion } from "./amanuensis";
import { api } from "./api";
import { app, editorRef } from "./app";
import { capture, restore } from "./docstate";
import { comparable, dropped, unknownCitations } from "./rewrite";

const kinds = (a: string, b: string) => dropped(a, b).map((d) => `${d.kind} ${d.source}`);

describe("what a rewrite dropped", () => {
  it("names lost links, citations, labels, notes, pictures and equations", () => {
    expect(kinds("See [the docs](https://a.b/c) and [@smith2020; @lee19], [@fig:x], $E=mc^2$.[^1]", "See the docs.")).toEqual([
      "link [the docs](https://a.b/c)",
      "footnote [^1]",
      "equation $E=mc^2$",
      "citation [@smith2020]",
      "citation [@lee19]",
      "reference [@fig:x]",
    ]);
    expect(kinds("## Pods {#pods .lesson}\n\n![A pod](assets/d/p.png)", "## Pods")).toEqual(["image ![A pod](assets/d/p.png)", "label {#pods .lesson}"]);
  });
  it("accepts details that moved or were written another way", () => {
    expect(kinds("As [@smith2020, p. 4] says, [read this](https://a.b).", "[Here](https://a.b) @smith2020 says so.")).toEqual([]);
    expect(kinds("$a + b$", "$a+b$")).toEqual([]);
  });
  it("doesn't mistake code, prices or email addresses for them", () => {
    expect(kinds("Set `$HOME` and `$PATH`. It costs $5 or $6. Write to me@example.com.\n\n```sh\necho $A $B [x](y)\n```", "Nothing.")).toEqual([]);
  });
  it("spots citations that aren't in the references", () => {
    expect(unknownCitations("Old [@had].", "New [@had; @real; @madeup] and [@fig:x].", ["real"])).toEqual(["[@madeup]"]);
  });
  it("compares edits, but not a sentence turned into a table", () => {
    expect(comparable("The cat sat on the mat.", "The cat sat on a mat.")).toBe(true);
    expect(comparable("Use A for x and B for y.", "| Use | For |\n| --- | --- |\n| A | x |\n| B | y |")).toBe(false);
  });
});

describe("a rewrite's card", () => {
  let editor: ReturnType<typeof openEditor>;
  beforeEach(() => {
    editor = openEditor("The scheduler utilizes nodes.\n\nA node is utilized fully.\n\nNodes are cheap. Nodes are cheap.");
    editorRef.current = editor;
    const text = "The scheduler uses nodes.";
    app.set({ proposal: { id: "p", label: "Improve", instruction: "", text, status: "done", from: 1, to: 30, replace: true, original: "The scheduler utilizes nodes.", versions: [{ text: "first", ask: "" }, { text, ask: "Shorter" }], at: 1, top: 0, left: 0 } });
  });
  afterEach(() => {
    closeProposal();
    editor.destroy();
    editorRef.current = null;
    vi.restoreAllMocks();
  });
  it("keeps the author's edits with the version they were made to", () => {
    editProposal("Mine.");
    showVersion(0);
    expect(app.get().proposal!.text).toBe("first");
    showVersion(1);
    expect(app.get().proposal!.text).toBe("Mine.");
  });
  it("offers only matching changes that are really there, once, and outside the passage", async () => {
    const asked = vi.spyOn(api, "elsewhere").mockResolvedValue({
      edits: [
        { old: "is utilized fully", new: "is used fully", why: "" },
        { old: "Nodes are cheap", new: "x", why: "twice" },
        { old: "not in the document", new: "x", why: "" },
        { old: "scheduler utilizes", new: "x", why: "in the passage" },
      ],
    });
    await findElsewhere();
    expect(asked.mock.calls[0][1]).toBe("[…]\n\nA node is utilized fully.\n\nNodes are cheap. Nodes are cheap.");
    expect(app.get().proposal!.elsewhere!.edits.map((e) => e.old)).toEqual(["is utilized fully"]);
    keepElsewhere(0, true);
    acceptProposal("replace");
    expect(editor.getText({ blockSeparator: "\n" })).toBe("The scheduler uses nodes.\nA node is used fully.\nNodes are cheap. Nodes are cheap.");
    editor.commands.undo();
    expect(editor.getText({ blockSeparator: "\n" })).toContain("scheduler utilizes nodes.\nA node is utilized fully.");
  });
  it("leaves out matching changes unless the author opts in", async () => {
    vi.spyOn(api, "elsewhere").mockResolvedValue({ edits: [{ old: "is utilized fully", new: "is used fully", why: "" }] });
    await findElsewhere();
    expect(app.get().proposal!.elsewhere!.edits[0].keep).toBe(false);
    acceptProposal("replace");
    expect(editor.getText()).toContain("A node is utilized fully.");
  });
});

describe("combining two sections", () => {
  const DOC = "## Unit {.unit}\n\n### One {.lesson}\n\nFirst.\n\n### Two {.lesson}\n\n<!-- intent: Why. -->\n\nSecond.\n\n### Three {.lesson}\n\nTo *understand* it.";
  it("takes off what the model went on to copy from the next section", () => {
    const after = "Three\n\nTo understand it.\n\nMore.";
    expect(trimNext("### Both {.lesson}\n\nAll.\n\nThree\n\nTo understand it.", after)).toBe("### Both {.lesson}\n\nAll.");
    expect(trimNext("### Both\n\nAll.\n\n### Three {.lesson}\n\nTo *understand* it.", after)).toBe("### Both\n\nAll.");
    expect(trimNext("### Both\n\nAll.", after)).toBe("### Both\n\nAll.");
    expect(trimNext("Three", after)).toBe("Three");
  });
  it("replaces both with the one, and leaves the rest alone", () => {
    const editor = openEditor(DOC);
    editorRef.current = editor;
    const at: number[] = [];
    editor.state.doc.forEach((n, pos) => n.type.name === "heading" && at.push(pos));
    pickSection(editor, at[1], { shift: false, add: false });
    pickSection(editor, at[2], { shift: true, add: false });
    expect(picked(editor.state).apart).toEqual([]);
    const { from, to } = editor.state.selection;
    app.set({ proposal: { id: "c", label: "Ask", instruction: "", text: "### Both {.lesson}\n\n<!-- intent: Why. -->\n\nAll.\n\n- a", status: "done", from, to, replace: true, top: 0, left: 0 } });
    acceptProposal("replace");
    expect(editor.getMarkdown().trim()).toBe("## Unit {.unit}\n\n### Both {.lesson}\n\n<!-- intent: Why. -->\n\nAll.\n\n- a\n\n### Three {.lesson}\n\nTo *understand* it.");
    editor.destroy();
    editorRef.current = null;
  });
});

describe("sections ticked in the outline", () => {
  const DOC = "# A\n\nOne.\n\n# B\n\nTwo.\n\n# C\n\nThree.\n\n---\n\n# D\n\nFour.";
  const start = (titles: string) => {
    const editor = openEditor(DOC);
    editorRef.current = editor;
    const picks: number[] = [];
    editor.state.doc.forEach((n, pos) => n.type.name === "heading" && titles.includes(n.textContent) && picks.push(...sectionBlocks(editor.state.doc, pos)));
    tickBlocks(editor, picks);
    return editor;
  };
  const text = (editor: ReturnType<typeof openEditor>) => editor.getMarkdown().trim().replace(/\n+/g, " ");
  const all = DOC.replace(/\n+/g, " ");
  afterEach(() => {
    closeProposal();
    editorRef.current?.destroy();
    editorRef.current = null;
  });
  it("are sent together, and the new text takes the place of all of them in one step", async () => {
    const editor = start("AC");
    const runs = pickedRuns(editor.state);
    expect(runs).toHaveLength(2);
    const sent = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    editor.view.coordsAtPos = () => ({ left: 0, right: 0, top: 0, bottom: 0 });
    await combineSections(runs);
    expect(JSON.parse(String(sent.mock.calls[0][1]!.body)).selection.replace(/\n+/g, " ")).toBe("# A One. # C Three. ---");
    app.set({ proposal: { ...app.get().proposal!, status: "done", text: "# AC\n\nBoth." } });
    acceptProposal("replace");
    expect(text(editor)).toBe("# AC Both. # B Two. # D Four.");
    editor.commands.undo();
    expect(text(editor)).toBe(all);
    vi.restoreAllMocks();
  });
  it("move and go together", () => {
    const editor = start("AC");
    const heads: number[] = [];
    editor.state.doc.forEach((n, pos) => n.type.name === "heading" && heads.push(pos));
    const runs = pickedRuns(editor.state);
    moveRuns(runs, "end");
    expect(text(editor)).toBe("# B Two. # D Four. # A One. # C Three. ---");
    editor.commands.undo();
    moveRuns(runs, heads[1]);
    expect(text(editor)).toBe("# A One. # C Three. --- # B Two. # D Four.");
    editor.commands.undo();
    moveRuns(runs, heads[0]);
    expect(text(editor)).toBe("# A One. # C Three. --- # B Two. # D Four.");
    editor.commands.undo();
    deleteRuns(runs, "2 sections");
    expect(text(editor)).toBe("# B Two. # D Four.");
  });
});

describe("changing the level of sections", () => {
  const DOC = "## A {.unit}\n\n### B {.lesson}\n\nText.\n\n#### C {#c .topic}\n\n### D {.lesson}\n\n### E {.assessment .formative}\n\n## F {.unit}";
  let editor: ReturnType<typeof openEditor>;
  const heads = () => editor.getMarkdown().split("\n").filter((l) => l.startsWith("#"));
  const at = (title: string) => sections(editor.state.doc).find((s) => s.title === title)!.pos;
  const can = (title: string) => ([-1, 1] as const).map((d) => canShift(sections(editor.state.doc), at(title), d));
  beforeEach(() => {
    editor = openEditor(DOC);
    editorRef.current = editor;
    app.set({ meta: { ...app.get().meta, mode: "curriculum", level: "course" } });
  });
  afterEach(() => {
    editor.destroy();
    editorRef.current = null;
    app.set({ meta: { ...app.get().meta, mode: "general" } });
  });
  it("takes the subsections along, and the marks follow, in one step", () => {
    shiftSections([at("B")], -1);
    expect(heads()).toEqual(["## A {.unit}", "## B {.unit}", "### C {#c .lesson}", "### D {.lesson}", "### E {.assessment .formative}", "## F {.unit}"]);
    editor.commands.undo();
    expect(heads()).toEqual(DOC.split("\n").filter((l) => l.startsWith("#")));
    shiftSections([at("F")], 1);
    expect(heads().at(-1)).toBe("### F {.lesson}");
  });
  it("shifts several, which stay ticked", () => {
    const { doc } = editor.state;
    tickBlocks(editor, [...sectionBlocks(doc, at("D")), ...sectionBlocks(doc, at("E"))]);
    shiftSections([at("D"), at("E")], 1);
    expect(heads().slice(3, 5)).toEqual(["#### D {.topic}", "#### E {.assessment .formative}"]);
    expect(picked(editor.state).picks).toHaveLength(2);
    shiftSections([at("D"), at("E")], -1);
    shiftSections([at("D"), at("E")], -1);
    expect(heads().slice(3, 5)).toEqual(["## D {.unit}", "## E {.assessment .formative}"]);
  });
  it("only goes where the outline allows", () => {
    expect([can("A"), can("B"), can("D"), can("F")]).toEqual([[false, false], [true, false], [true, true], [false, true]]);
    shiftSections([at("A")], -1);
    shiftSections([at("B")], 1);
    expect(heads()[1]).toBe("### B {.lesson}");
  });
});

describe("replying to a margin note", () => {
  const note = (): Annotation => ({ id: "n", from: 5, to: 14, text: "scheduler", type: "suggestion", suggestion: { kind: "clarity", severity: "suggest", quote: "scheduler", replacement: "planner", explanation: "why" }, createdAt: 1 });
  it("changes the suggestion, keeps the conversation, and survives reopening", async () => {
    const editor = openEditor("The scheduler runs.");
    editorRef.current = editor;
    dispatchAnno(editor, { type: "add", annos: [note()] });
    const get = () => annoState(editor).annos[0];
    vi.spyOn(api, "noteReply").mockResolvedValue({ reply: "Fair.", outcome: "change", replacement: "kube-scheduler" });
    await replyToNote(get(), "Use its real name");
    expect(get().suggestion!.replacement).toBe("kube-scheduler");
    expect(get().thread!.map((t) => t.content)).toEqual(["Use its real name", "Fair."]);
    const saved = JSON.parse(JSON.stringify(capture(editor.state.doc, { annos: annoState(editor).annos, research: [], chat: [], seen: [], dismissed: [], accepted: [] })));
    expect(restore(saved, editor.state.doc)!.annos[0].thread).toHaveLength(2);
    vi.spyOn(api, "noteReply").mockRejectedValue(new Error("offline"));
    await replyToNote(get(), "And now?");
    expect(get().thread).toHaveLength(2);
    expect(get().replyError).toBe("offline");
    editor.destroy();
    editorRef.current = null;
    vi.restoreAllMocks();
  });
});

describe("requests", () => {
  it("are refused when they won't fit, not cut", () => {
    expect(() => assertFits(["x".repeat(200_000)], 32768, "gemma", "Shorter.")).toThrow(/too long for gemma: about 50,000 tokens, and it has room for 33,000\. Shorter\./);
    expect(() => assertFits(["x".repeat(200_000)], 262144, "gemma", "")).not.toThrow();
    expect(() => assertFits(["x".repeat(9e6)], null, "gemma", "")).not.toThrow();
    expect(roughTokens("")).toBe(0);
  });
  it("for another version carry the latest text and every earlier request", () => {
    const p = followUpPrompt("LATEST", ["Shorter", "Add a number"]);
    expect(p).toContain("<latest>\nLATEST\n</latest>");
    expect(p).toContain("- Shorter");
    expect(p).toContain("Now they ask: Add a number");
  });
});
