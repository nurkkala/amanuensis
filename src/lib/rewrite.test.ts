// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertFits, roughTokens } from "../../server/backends/context";
import { followUpPrompt } from "../../server/prompts/rewrite";
import type { Annotation } from "../editor/annotations";
import { annoState, dispatchAnno } from "../editor/annotations";
import { open as openEditor } from "../editor/markdown/testing";
import { acceptProposal, closeProposal, editProposal, findElsewhere, keepElsewhere, replyToNote, showVersion } from "./amanuensis";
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
    acceptProposal("replace");
    expect(editor.getText({ blockSeparator: "\n" })).toBe("The scheduler uses nodes.\nA node is used fully.\nNodes are cheap. Nodes are cheap.");
    editor.commands.undo();
    expect(editor.getText({ blockSeparator: "\n" })).toContain("scheduler utilizes nodes.\nA node is utilized fully.");
  });
  it("leaves out the ones the author unticks", async () => {
    vi.spyOn(api, "elsewhere").mockResolvedValue({ edits: [{ old: "is utilized fully", new: "is used fully", why: "" }] });
    await findElsewhere();
    keepElsewhere(0, false);
    acceptProposal("replace");
    expect(editor.getText()).toContain("A node is utilized fully.");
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
