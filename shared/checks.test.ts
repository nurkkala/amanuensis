import { describe, expect, it } from "vitest";
import { DocStyleSchema, effectiveGuide, emptyDocStyle, emptyGuide, stylePrompt, StyleGuideSchema } from "./checks";
import { habitKeys, isQuiet, offer, record, type Learning } from "./learning";
import type { Suggestion } from "./schemas";
import { fromFile, mergeGuides, toFile } from "./style-file";

const term = (id: string, use: string, ...not: string[]) => ({ id, use, not, note: "" });

describe("style guide", () => {
  it("lets the document win, and switch entries off", () => {
    const app = { ...emptyGuide(), terms: [term("a", "email", "e-mail"), term("b", "dataset", "data set")], rules: [{ id: "r", text: "Be brief.", quiet: "" }] };
    app.mechanics.spelling = "us";
    const doc = { ...emptyDocStyle(), terms: [term("d", "e-mail", "email")], off: ["r"] };
    doc.mechanics.spelling = "uk";
    const g = effectiveGuide(app, doc);
    expect(g.terms.map((t) => t.id)).toEqual(["d", "b"]);
    expect(g.rules).toEqual([]);
    expect(g.mechanics.spelling).toBe("uk");
  });
  it("puts only relevant terms in a prompt, within the limit", () => {
    const g = { ...emptyGuide(), terms: [term("a", "email", "e-mail"), term("b", "dataset", "data set")], rules: [{ id: "r", text: "Be brief.", quiet: "" }] };
    const p = stylePrompt(g, "We sent an e-mail.");
    expect(p).toContain("email");
    expect(p).not.toContain("dataset");
    expect(p).toContain("Be brief.");
    const many = { ...g, terms: Array.from({ length: 300 }, (_, i) => term(String(i), `use${i}`, `not${i}`)) };
    expect(stylePrompt(many, "").length).toBeLessThanOrEqual(1200);
    expect(stylePrompt(emptyGuide(), "x")).toBe("");
  });
  it("reads incomplete files", () => {
    expect(StyleGuideSchema.parse({})).toEqual(emptyGuide());
    expect(DocStyleSchema.parse({ mechanics: { spelling: "klingon" } })).toEqual(emptyDocStyle());
  });
});

const s = (quote: string, replacement: string, explanation: string, kind = "style", severity = "suggest") => ({ quote, replacement, explanation, kind, severity }) as Suggestion;
const many = (n: number, x: Suggestion, o: "accepted" | "dismissed", from: Learning = { habits: [] }) => Array.from({ length: n }).reduce<Learning>((l) => record(l, x, o), from);

describe("learning", () => {
  const passive = s("The valve was opened by the operator", "The operator opened the valve", "Prefer the active voice.");
  it("proposes a rule after three dismissals, never before", () => {
    expect(offer(many(2, passive, "dismissed"), [])).toBeNull();
    expect(offer(many(3, passive, "dismissed"), [])).toMatchObject({ key: "topic:passive", question: "You keep dismissing suggestions about the passive voice. Stop making them?" });
  });
  it("not when the author sometimes accepts them, has a rule, or said no", () => {
    expect(offer(many(1, passive, "accepted", many(3, passive, "dismissed")), [])).toBeNull();
    const l = many(3, passive, "dismissed");
    expect(offer(l, ["topic:passive"])).toBeNull();
    expect(offer({ habits: l.habits.map((h) => ({ ...h, declined: true })) }, [])).toBeNull();
  });
  it("learns word swaps both ways", () => {
    const swap = s("Utilize", "use", "Plainer.", "terminology");
    expect(offer(many(3, swap, "dismissed"), [])).toMatchObject({ rule: { quiet: "swap:utilize>use" } });
    expect(offer(many(3, swap, "accepted"), [])).toMatchObject({ term: { use: "use", not: ["utilize"] } });
  });
  it("keeps no passages", () => {
    expect(JSON.stringify(many(3, s("The patient, Jo Bloggs, was admitted on 3 May.", "Jo Bloggs was admitted.", "Prefer the active voice."), "dismissed"))).not.toContain("Bloggs");
    expect(habitKeys(s("300,000 km/s", "299,792 km/s", "Exact value.", "correctness", "important"))).toEqual([]);
  });
  it("silences what a rule covers, and nothing else", () => {
    expect(isQuiet(passive, ["topic:passive"])).toBe(true);
    expect(isQuiet(s("teh", "the", "Typo.", "grammar"), ["topic:passive"])).toBe(false);
    expect(isQuiet(s("allowlist", "whitelist", "Common term.", "terminology"), [], [{ use: "allowlist", not: ["whitelist"] }])).toBe(true);
  });
});

describe("the style guide file", () => {
  let n = 0;
  const id = () => `n${n++}`;
  const guide = { ...emptyGuide(), terms: [{ id: "a", use: "no", not: ["nope", "1.0"], note: "Short: yes" }], glossary: [{ id: "b", term: "PLC", expansion: "programmable logic controller", definition: "Runs the # loop." }], rules: [{ id: "c", text: "Say “you”.", quiet: "" }, { id: "d", text: "Passive is fine.", quiet: "topic:passive" }] };
  guide.mechanics.spelling = "oxford";
  const bare = (g: typeof guide) => JSON.parse(JSON.stringify(g, (k, v) => (k === "id" ? undefined : v)));
  it("survives a round trip", () => expect(bare(fromFile(toFile(guide), id) as typeof guide)).toEqual(bare(guide)));
  it("forgives a hand-made file, and refuses others", () => {
    const g = fromFile("terms:\n  - use: email\n    instead of: e-mail\n  - nonsense\nconventions: { spelling: Klingon }\nrules: Be brief.", id);
    expect(g.terms).toMatchObject([{ use: "email", not: ["e-mail"] }]);
    expect(g.rules).toMatchObject([{ text: "Be brief." }]);
    expect(g.mechanics.spelling).toBe("");
    expect(() => fromFile("hello", id)).toThrow("isn't a style guide");
    expect(() => fromFile("a: [", id)).toThrow("can't be read");
  });
  it("merges without duplicates", () => {
    const m = mergeGuides(guide, fromFile("terms: [{ use: No, instead of: [nah] }]\nrules: [Say “you”., Be brief.]", id));
    expect(m.terms).toMatchObject([{ use: "No", not: ["nah"] }]);
    expect(m.rules.map((r) => r.text)).toEqual(["Passive is fine.", "Say “you”.", "Be brief."]);
  });
});
