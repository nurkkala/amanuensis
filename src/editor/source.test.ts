// @vitest-environment jsdom
import { undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALL_LANGUAGES, COMMON, fenced, languageNamed, languageOfFile } from "./codeEditor";
import { open as openDocument } from "./markdown/testing";
import { codeFrom, showText, sourceExtensions } from "./source";

const FILE = "---\ntitle: A\n---\n\n# One {.unit}\n\nSee [@smith] and $x^2$, `[@not]`.\n\n<!-- intent: Why {.x} -->\n\n- a\n\tb\rc\n";
let view: EditorView;
const open = (text: string) => {
  const typed = vi.fn<(text: string) => void>();
  view = new EditorView({ parent: document.body, state: EditorState.create({ doc: text, extensions: sourceExtensions(typed, () => {}) }) });
  return typed;
};
const press = (key: string, mod = false) => runScopeHandlers(view, new KeyboardEvent("keydown", { key, ctrlKey: mod }), "editor");
const select = (words: string) => {
  const at = view.state.sliceDoc().indexOf(words);
  view.dispatch({ selection: { anchor: at, head: at + words.length } });
};
afterEach(() => view?.destroy());

describe("the source editor", () => {
  it("gives back the file exactly, odd line endings included", () => {
    const typed = open(FILE);
    expect(view.state.sliceDoc()).toBe(FILE);
    view.dispatch({ changes: { from: FILE.length, insert: "x" } });
    expect(typed).toHaveBeenLastCalledWith(`${FILE}x`);
  });
  it("marks attributes, citations and math, but not in code or notes", () => {
    open(FILE);
    const found = (c: string) => [...view.dom.querySelectorAll(c)].map((e) => e.textContent);
    expect(found(".md-attrs")).toEqual(["{.unit}"]);
    expect(found(".md-cite")).toEqual(["[@smith]"]);
    expect(found(".md-math")).toEqual(["$x^2$"]);
  });
  it("shows text from elsewhere without calling it typed, and leaves the cursor in its words", () => {
    const typed = open("One two three.");
    select("three");
    showText(view, "Zero. One two three.");
    const { from, to } = view.state.selection.main;
    expect(view.state.sliceDoc(from, to)).toBe("three");
    expect(typed).not.toHaveBeenCalled();
  });
  it("puts marks around words and takes them off", () => {
    open("One two three.");
    select("two");
    press("b", true);
    expect(view.state.sliceDoc()).toBe("One **two** three.");
    press("i", true);
    expect(view.state.sliceDoc()).toBe("One ***two*** three.");
    press("i", true);
    expect(view.state.sliceDoc()).toBe("One **two** three.");
    press("b", true);
    expect(view.state.sliceDoc()).toBe("One two three.");
    undo(view);
    expect(view.state.sliceDoc()).toContain("**two**");
  });
  it("colors code as its own language, and indents it that way", async () => {
    open("```{.python #lst:f}\ndef f(x):\n```\n");
    await vi.waitFor(() => expect([...view.dom.querySelectorAll(".md-keyword")].map((e) => e.textContent)).toEqual(["def"]), 5000);
    view.dispatch({ selection: { anchor: view.state.sliceDoc().indexOf("):") + 2 } });
    press("Enter");
    expect(view.state.sliceDoc()).toMatch(/def f\(x\):\n +\n```/);
  });
  it("goes on with a list, indents with Tab, and leaves ⌘/ to the app", () => {
    open("- a");
    view.dispatch({ selection: { anchor: 3 } });
    press("Enter");
    expect(view.state.sliceDoc()).toBe("- a\n- ");
    press("Tab");
    expect(view.state.sliceDoc()).toBe("- a\n  - ");
    expect(press("/", true)).toBe(false);
  });
});

describe("languages", () => {
  it("each have one word of their own that finds them again", () => {
    expect(new Set(ALL_LANGUAGES.map((l) => l.name)).size).toBe(ALL_LANGUAGES.length);
    for (const l of ALL_LANGUAGES) {
      expect(l.name).toMatch(/^[\w+#-]+$/);
      expect(l.words).toContain(languageNamed(l.name)!.name.toLowerCase());
    }
    expect(COMMON.filter((name) => !ALL_LANGUAGES.some((l) => l.name === name))).toEqual([]);
  });
  it("come from file names, and files go in whole", async () => {
    expect(["lab.py", "config.json", "run.sh", "Dockerfile", "notes.zzz"].map(languageOfFile)).toEqual(["python", "json", "bash", "dockerfile", ""]);
    expect(fenced("markdown", "```js\n1\n```\n")).toBe("````markdown\n```js\n1\n```\n````");
    const refused = vi.fn();
    const files = [new File(['{"a": 1}\r\n'], "a.json"), new File(["\0\x01"], "b.bin"), new File(["x"], "c.png", { type: "image/png" })];
    expect(await codeFrom(files, refused)).toBe('```json\n{"a": 1}\n```');
    expect(refused).toHaveBeenCalledTimes(2);
  });
});

describe("a code block in the formatted document", () => {
  const DOC = "Before.\n\n```{.python #lst:f}\ndef f():\n    pass\n```\n\nAfter.";
  const code = (e: ReturnType<typeof openDocument>) => EditorView.findFromDOM(e.view.dom.querySelector<HTMLElement>(".cm-editor")!)!;
  it("passes on what is typed, and undoes it with the document", () => {
    const e = openDocument(DOC);
    const cm = code(e);
    cm.dispatch({ changes: [{ from: 4, to: 5, insert: "go" }, { from: 17, insert: "  # x" }] });
    expect(e.getMarkdown().trim()).toBe(DOC.replace("def f", "def go").replace("pass", "pass  # x"));
    e.commands.undo();
    expect(e.getMarkdown().trim()).toBe(DOC);
    expect(cm.state.sliceDoc()).toBe("def f():\n    pass");
    e.destroy();
  });
  it("follows changes from elsewhere, language included, in the same editor", () => {
    const e = openDocument(DOC);
    const cm = code(e);
    let pos = 0;
    e.state.doc.forEach((n, at) => n.type.name === "codeBlock" && (pos = at));
    e.view.dispatch(e.state.tr.insertText("x", pos + 1));
    expect(cm.state.sliceDoc()).toBe("xdef f():\n    pass");
    const node = e.state.doc.nodeAt(pos)!;
    e.view.dispatch(e.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, language: "json", info: "{.json #lst:f}" }));
    expect(code(e)).toBe(cm);
    expect(e.getMarkdown()).toContain("```{.json #lst:f}");
    e.destroy();
  });
  it("leaves through its edges", () => {
    const e = openDocument("```js\n1\n```");
    const cm = code(e);
    cm.dispatch({ selection: { anchor: 1 } });
    runScopeHandlers(cm, new KeyboardEvent("keydown", { key: "ArrowDown" }), "editor");
    e.view.dispatch(e.state.tr.insertText("Next"));
    expect(e.getMarkdown().trim()).toBe("```js\n1\n```\n\nNext");
    e.destroy();
  });
});
