import { Schema } from "@tiptap/pm/model";
import { describe, expect, it } from "vitest";
import type { Annotation } from "../editor/annotations";
import { bound, capture, INTERRUPTED, restore, type LiveState } from "./docstate";
import { anchorFor, flatten, reanchor } from "./reanchor";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    hr: { group: "block" },
    text: { group: "inline" },
    math: { group: "inline", inline: true, atom: true },
  },
});
const p = (...parts: string[]) => schema.node("paragraph", null, parts.filter(Boolean).map((t) => (t === "$" ? schema.node("math") : schema.text(t))));
const doc = (...ps: (string | string[])[]) => schema.node("doc", null, ps.map((x) => (x === "---" ? schema.node("hr") : p(...[x].flat()))));

/** The nth occurrence of some text, as positions. */
function find(d: ReturnType<typeof doc>, text: string, n = 0) {
  const flat = flatten(d);
  let i = -1;
  for (let k = 0; k <= n; k++) i = flat.text.indexOf(text, i + 1);
  return { from: flat.pos[i], to: flat.pos[i + text.length - 1] + 1 };
}
const live = (patch: Partial<LiveState> = {}): LiveState => ({ annos: [], research: [], chat: [], seen: [], dismissed: [], accepted: [], ...patch });
const claim = (d: ReturnType<typeof doc>, text: string, n = 0, more: Partial<Annotation> = {}): Annotation => ({
  id: `${text}${n}`,
  ...find(d, text, n),
  text,
  type: "claim",
  claim: { quote: text, claim: text, checkworthiness: "high" },
  createdAt: 1,
  ...more,
});
const roundTrip = (a: ReturnType<typeof doc>, l: LiveState, b = a) => restore(JSON.parse(JSON.stringify(capture(a, l))), b);

describe("flatten", () => {
  it("reads text just as annotations do", () => {
    const d = doc(["one ", "$", " two"], "---", "", "three");
    expect(flatten(d).text).toBe(d.textBetween(0, d.content.size, "\n", "\uFFFC"));
  });
});

describe("finding passages again", () => {
  const again = (a: ReturnType<typeof doc>, text: string, n: number, b: ReturnType<typeof doc>) => {
    const { from, to } = find(a, text, n);
    return reanchor(flatten(b), anchorFor(flatten(a), from, to)!);
  };
  const a = doc("The rate is 5% in spring.", "Costs rise. The rate is 5% in autumn.");

  it("follows text that moved", () => {
    const b = doc("A new opening paragraph.", "The rate is 5% in spring.", "Costs rise. The rate is 5% in autumn.");
    expect(again(a, "rate is 5%", 0, b)).toEqual(find(b, "rate is 5%", 0));
    expect(again(a, "rate is 5%", 1, b)).toEqual(find(b, "rate is 5%", 1));
  });
  it("drops it rather than jump to a lookalike", () => {
    expect(again(a, "5%", 0, doc("Nothing alike here.", "We paid 5% more than them, all told."))).toBeNull();
    const twins = doc("Same line.", "Same line.");
    expect(reanchor(flatten(twins), { from: 1, to: 10, text: "Same line", before: "", after: "" })).toBeNull();
  });
  it("drops it when the text is gone", () => {
    expect(again(a, "rate is 5%", 0, doc("The rate was 6% in spring."))).toBeNull();
  });
  it("tells twins apart when the document is unchanged", () => {
    const line = "The same long sentence, repeated word for word, over and over again.";
    const d = doc(...Array(5).fill(line));
    const out = roundTrip(d, live({ annos: [claim(d, "repeated", 2)] }));
    expect(out.annos[0]).toMatchObject(find(d, "repeated", 2));
  });
});

describe("notes file", () => {
  const d = doc("Water boils at 90 °C at sea level.", "A second paragraph to stand on.");
  it("brings everything back, settling what was interrupted", () => {
    const fact = { verdict: "refuted" as const, confidence: 0.9, summary: "No.", correction: "", sources: [] };
    const out = roundTrip(
      d,
      live({
        annos: [
          claim(d, "boils", 0, { fact: { status: "done", result: fact } }),
          claim(d, "second", 0, { fact: { status: "checking" } }),
          { ...claim(d, "stand"), type: "suggestion", claim: undefined, suggestion: { kind: "clarity", severity: "info", quote: "stand", replacement: "lean", explanation: "" } },
        ],
        research: [{ id: "r", kind: "research", title: "t", passage: "p", anchor: find(d, "sea level"), status: "running" }],
        chat: [
          { id: "u", role: "user", content: "Hi" },
          { id: "a", role: "assistant", content: "Hel", streaming: true, status: "Searching…" },
        ],
        dismissed: ["x"],
        seen: [{ title: "T", url: "https://example.org", quote: "", stance: "context" }],
      }),
    );
    expect(out.annos.map((a) => a.fact?.status)).toEqual(["done", undefined, undefined]);
    expect(out.annos[0].fact?.result).toEqual(fact);
    expect(out.research[0]).toMatchObject({ status: "error", error: INTERRUPTED, anchor: find(d, "sea level") });
    expect(out.chat[1]).toMatchObject({ content: "Hel", streaming: false, error: INTERRUPTED });
    expect(out.chat[1].status).toBeUndefined();
    expect([out.dismissed.length, out.seen.length]).toEqual([1, 1]);
  });

  it("never throws, and drops only what's damaged", () => {
    const empty = live();
    for (const bad of [null, undefined, 3, "x", [], {}, { annos: "no", chat: 5, research: { a: 1 } }, { annos: [null, 1, { id: 3 }] }]) expect(restore(bad, d)).toEqual(empty);
    const saved = JSON.parse(JSON.stringify(capture(d, live({ annos: [claim(d, "boils"), claim(d, "second")] }))));
    delete saved.annos[0].claim;
    expect(restore(saved, d).annos.map((a) => a.text)).toEqual(["second"]);
    expect(restore({ research: [{ id: "r", kind: "research", title: "", passage: "", anchor: null, status: "done" }] }, d).research).toEqual([]);
  });

  it("keeps author confirmations when trimming a large automatic review", () => {
    const confirmed = claim(d, "boils", 0, { confirmedAt: 20 });
    const notes = Array.from({ length: 400 }, (_, i) => ({ ...claim(d, "stand"), id: String(i) }));
    const saved = capture(d, live({ annos: [confirmed, ...notes], reviewCache: { model: "local", keys: ["a"] } }));
    expect(saved.annos).toHaveLength(400);
    expect(saved.annos.find(a => a.id === confirmed.id)?.confirmedAt).toBe(20);
    expect(saved.reviewCache).toBeUndefined();
  });

  it("stays within its size, keeping the newest", () => {
    const chat = Array.from({ length: 100 }, (_, i) => ({ id: String(i), role: "user" as const, content: "x".repeat(1000) }));
    const out = bound(capture(d, live({ chat, dismissed: ["keep me"] })), 20_000);
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(20_000);
    expect(out.chat.at(-1)?.id).toBe("99");
    expect(out.dismissed).toEqual(["keep me"]);
  });
});
