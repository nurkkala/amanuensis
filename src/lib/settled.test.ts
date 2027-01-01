// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Suggestion } from "../../shared/schemas";
import { acceptedChange, changedSentences, dismissal, touches, unsettled } from "./settled";

vi.hoisted(() => {
  // jsdom has no layout, which scrolling to the cursor asks for.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
const review = vi.hoisted(() => vi.fn());
vi.mock("./api", async (real) => {
  const actual = await real<typeof import("./api")>();
  return { ...actual, api: { ...actual.api, review } };
});

const tip = (quote: string, replacement: string, severity: Suggestion["severity"] = "suggest"): Suggestion => ({ kind: "clarity", severity, quote, replacement, explanation: "Because." });

describe("what the author has decided", () => {
  const old = "We utilize two cores. They run at once.. Then we stop.";
  const accept = (was: string, now: string, text = old) => {
    const at = text.indexOf(was);
    const after = text.replace(was, () => now);
    return { text: after, change: acceptedChange(text, after, at, was)! };
  };

  it("isn't undone, not even as an error", () => {
    const { text, change } = accept("utilize", "use");
    expect(change).toMatchObject({ was: "utilize", now: "use" });
    expect(unsettled([tip("use", "utilize", "important"), tip("We use two", "We utilize two", "important")], text, [change], [])).toEqual([]);
  });
  it("covers punctuation, in that place only", () => {
    const { text, change } = accept("..", ".");
    expect(unsettled([tip("once.", "once..", "important")], text, [change], [])).toEqual([]);
    const other = tip("stop.", "finish.");
    expect(unsettled([other], text, [change], [])).toEqual([other]);
  });
  it("isn't reworked as a matter of taste, but a mistake in it is reported", () => {
    const { text, change } = accept("They run at once..", "Both run simultaneously.");
    expect(unsettled([tip("simultaneously", "together"), tip("Both run", "")], text, [change], [])).toEqual([]);
    const mistake = tip("Both run", "Both runs", "important");
    expect(unsettled([mistake], text, [change], [])).toEqual([mistake]);
    const wider = tip(text, `First: ${text}`);
    expect(unsettled([wider], text, [change], [])).toEqual([wider]);
  });
  it("covers wording that was taken out", () => {
    const { text, change } = accept(" two", "");
    expect(change.now).toBe("");
    expect(unsettled([tip("use cores", "x"), tip("utilize cores", "utilize two cores")], text, [change], [])).toEqual([tip("use cores", "x")]);
  });
  it("includes what was dismissed", () => {
    const no = [dismissal(tip("cores", "processors"))];
    expect(unsettled([tip("cores", "processors", "important"), tip("cores", "CPUs"), tip("cores", "")], old, [], no)).toEqual([]);
    expect(unsettled([tip("cores", "core", "important")], old, [], no)).toHaveLength(1);
  });
});

describe("second looks", () => {
  it("keep to the sentences that are new", () => {
    const text = "One is here. Two is new. Three is here.";
    expect(changedSentences(text, new Set())).toBeNull();
    const changed = changedSentences(text, new Set(["One is here.", "Three is here."]))!;
    expect(changed.map((s) => s.text)).toEqual(["Two is new."]);
    expect(touches(text, "new", changed)).toBe(true);
    expect(touches(text, "Three", changed)).toBe(false);
    expect(touches(text, "is here", changed)).toBe(false);
  });
});

describe("the watcher", async () => {
  const { app, editorRef } = await import("./app");
  const { applySuggestion, watcher } = await import("./amanuensis");
  const { annoState, dispatchAnno } = await import("../editor/annotations");
  const { find, open, typeAfter } = await import("../editor/markdown/testing");
  const FIRST = "We utilize two cores for all of the work. The tasks run at the same time.";
  let editor: ReturnType<typeof open>;
  const wait = () => vi.advanceTimersByTimeAsync(10_000);
  const notes = () => annoState(editor).annos.map((a) => a.suggestion?.quote ?? a.claim?.quote);
  const replies = (...suggestions: Suggestion[]) => review.mockResolvedValueOnce({ suggestions, claims: [] });

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => new Response("{}", { headers: { "content-type": "application/json" } }));
    review.mockReset().mockResolvedValue({ suggestions: [], claims: [] });
    app.set({ accepted: [], dismissed: [], reviewCache: undefined, settings: {
      roles: {watcher:"demo"}, backends: [{id:"demo",kind:"demo"}],
      watch: {mode:"pauses",delayMs:2500,autoFactCheck:false},
    } as import("../../shared/schemas").Settings });
    editor = open("Start.");
    editorRef.current = editor;
    watcher.attach(editor);
    editor.on("update", () => watcher.onEdit());
    replies(tip("utilize", "use"), tip("at the same time", "simultaneously"));
    editor.commands.setContent(`${FIRST}\n\n# End`, { contentType: "markdown" });
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    await wait();
  });
  afterEach(() => {
    watcher.detach();
    editor.destroy();
    vi.useRealTimers();
  });

  it("reviews identical paragraphs independently", async () => {
    watcher.detach();
    app.set({ reviewCache: undefined });
    review.mockClear();
    editor.commands.setContent(FIRST + "\n\n" + FIRST, { contentType: "markdown" });
    replies(tip("utilize", "use"));
    replies(tip("utilize", "use"));
    watcher.attach(editor);
    await wait();
    expect(review).toHaveBeenCalledTimes(2);
    expect(notes()).toEqual(["utilize", "utilize"]);
    expect(new Set(annoState(editor).annos.map(a => a.from)).size).toBe(2);
  });

  it("clips the review to a selection without marking the surrounding paragraph complete", async () => {
    watcher.detach();
    app.set({ reviewCache: undefined });
    review.mockClear();
    watcher.attach(editor);
    watcher.queue.pause();
    watcher.queue.now("Selection", [find(editor, "two cores")]);
    await wait();
    expect(review.mock.calls.map(args => args[1])).toEqual(["two cores"]);
    expect(app.get().reviewCache).toBeUndefined();
    watcher.queue.resume();
    await wait();
    expect(review.mock.calls[1][1]).toEqual(FIRST);
  });

  it("aborts on revoked trust and refuses a remote Watcher even with external prompts enabled", async () => {
    const { access } = await import("./privacy");
    const { identity } = await import("../../shared/privacy");
    const { reviewProgress } = await import("./editorial");
    const settings = app.get().settings!;
    const b = { ...settings.backends[0], kind: "ollama" as const, model: "local", baseUrl: "http://localhost:11434" };
    review.mockClear();
    let finish!: () => void;
    review.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ suggestions: [tip("two", "2")], claims: [] });
    }));
    try {
      app.set({settings:{...settings,backends:[b]}});
      await wait();
      expect(reviewProgress.get().phase).toBe("blocked");
      access.set({trust: identity(b), ask:true});
      await wait();
      expect(review).toHaveBeenCalledTimes(1);
      const signal = review.mock.calls[0][4];
      access.set({trust:""});
      expect(signal.aborted).toBe(true);
      finish();
      const remote = {...b,baseUrl:"https://example.org"};
      app.set({settings:{...settings,backends:[remote]}});
      access.set({trust:identity(remote)});
      await wait();
      expect(notes()).not.toContain("two");
      expect(reviewProgress.get().phase).toBe("blocked");
      expect(review).toHaveBeenCalledTimes(1);
    } finally {
      access.set({trust:"", ask:false});
      app.set({settings});
    }
  });

  it("doesn't review a paragraph again for its own suggestion", async () => {
    expect(notes()).toEqual(["utilize", "at the same time"]);
    applySuggestion(annoState(editor).annos[0]);
    await wait();
    expect(editor.getText()).toContain("We use two cores");
    expect(review).toHaveBeenCalledTimes(1);
    expect(notes()).toEqual(["at the same time"]);
  });

  it("keeps to what the author changed next, and to what is settled", async () => {
    applySuggestion(annoState(editor).annos[0]);
    replies(tip("use", "utilize", "important"), tip("all of the work", "all work"), tip("every", "each"));
    typeAfter(editor, "same time.", " We check every result.");
    await wait();
    expect(review).toHaveBeenCalledTimes(2);
    expect(review.mock.calls[1][3]).toEqual({ dismissed: [], accepted: [{ was: "utilize", now: "use" }], changed: ["We check every result."] });
    expect(notes()).toEqual(["at the same time", "every"]);
  });

  it("keeps a claim whose wording was improved, unless its numbers changed", () => {
    const { from } = find(editor, "We utilize");
    const { to } = find(editor, "two cores");
    const text = "We utilize two cores";
    dispatchAnno(editor, { type: "add", annos: [{ id: "c", from, to, text, type: "claim", claim: { quote: text, claim: text, checkworthiness: "high" }, createdAt: 0 }] });
    applySuggestion(annoState(editor).annos.find((a) => a.suggestion?.quote === "utilize")!);
    expect(annoState(editor).annos.find((a) => a.id === "c")?.text).toBe("We use two cores");
    applySuggestion({ id: "n", ...find(editor, "two"), text: "two", type: "suggestion", suggestion: tip("two", "2"), createdAt: 0 });
    expect(annoState(editor).annos.some((a) => a.id === "c")).toBe(false);
  });

  describe("a suggestion whose words can't simply be replaced", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { SuggestionCard } = await import("../components/cards");
    /** Review `text`, then make the one change suggested. Gives the card as it was, and the text after. */
    const change = async (text: string, suggestion: Suggestion) => {
      watcher.detach();
      app.set({ reviewCache: undefined });
      editor.commands.setContent(text, { contentType: "markdown" });
      dispatchAnno(editor, { type: "clear" });
      replies(suggestion);
      watcher.attach(editor);
      await wait();
      const [anno] = annoState(editor).annos;
      const card = renderToStaticMarkup(createElement(SuggestionCard, { anno }));
      applySuggestion(anno);
      return { card, now: editor.getMarkdown().trim() };
    };
    it.each([
      ["the inside of a formula", "The area is $x^2$ here.", tip("x^2", "x^3"), "part of a formula"],
      ["the start of a formula", "The area is $x^2$ here.", tip("is $x", "was $x"), "part of a formula"],
      ["a citation's key", "As shown by [@smith, p. 4].", tip("smith", "jones"), "part of a formula"],
      ["words that occur twice", "Big data needs Big plans.", tip("Big", "Large"), "more than once"],
    ])("isn't applied to %s", async (_what, text, suggestion, why) => {
      const { card, now } = await change(text, suggestion);
      expect(now).toBe(text);
      expect(card).toContain(why);
      expect(card).not.toContain("Make this change");
    });
    it.each([
      ["words around a whole formula", "The area is $x^2$ here.", tip("is $x^2$ here", "here is $x^2$"), "The area here is $x^2$."],
      ["a word that is also part of another", "Just because we use it.", tip("use", "need"), "Just because we need it."],
      ["a word inside a link", "See [the docs](http://a.b) now.", tip("docs", "manual"), "See [the manual](http://a.b) now."],
    ])("is applied to %s, with no warning", async (_what, text, suggestion, after) => {
      const { card, now } = await change(text, suggestion);
      expect(now).toBe(after);
      expect(card).toContain("Make this change");
      expect(card).not.toContain("Missing");
    });
    it("warns that a link or a citation would go", async () => {
      const link = await change("See [the docs](http://a.b) for more.", tip("See the docs for", "Look for"));
      expect(link.card).toContain("Missing from the new text:</b> link [the docs](http://a.b)");
      expect(link.card).toContain("Make this change");
      const cite = await change("It rose fast [@smith].", tip("fast [@smith]", "quickly"));
      expect(cite.card).toContain("citation [@smith]");
      expect(cite.now).toBe("It rose quickly.");
    });
  });

  it("only rewords an outcome, or makes a matching change, where the words are whole and occur once", async () => {
    const { placeElsewhere, rewriteOutcome } = await import("./amanuensis");
    const text = "Know $x$ well.\n\nSort lists. Sort lists.\n\nRead maps.";
    editor.commands.setContent(text, { contentType: "markdown" });
    rewriteOutcome("x", "y");
    rewriteOutcome("Sort lists.", "Order lists.");
    expect(editor.getMarkdown().trim()).toBe(text);
    rewriteOutcome("Read maps.", "Draw maps.");
    expect(editor.getMarkdown()).toContain("Draw maps.");
    const nowhere = { from: 0, to: 0 };
    expect(placeElsewhere("x", nowhere)).toBeNull();
    expect(placeElsewhere("Sort", nowhere)).toBeNull();
    expect(placeElsewhere("Draw", nowhere)).not.toBeNull();
  });
});
