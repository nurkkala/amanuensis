// @vitest-environment jsdom
import { undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { showText, sourceExtensions } from "./source";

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
afterEach(() => view.destroy());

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
