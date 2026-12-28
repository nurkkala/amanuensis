import { describe, expect, it } from "vitest";
import type { z } from "zod";
import type { Backend, JsonRequest } from "../backends/types.js";
import { checkDocument } from "./run.js";
import { distinctNames, relatedGroups, relatedPassages, split, verbatim } from "./text.js";

describe("quotes", () => {
  const text = "The “old” pump — a 40 kg unit — runs at **full** speed.\nIt weighs 45 kg. It is red.";
  it("returns the document's own characters", () => {
    expect(verbatim(text, 'the "old" pump - a 40 kg unit')).toBe("The “old” pump — a 40 kg unit");
    expect(verbatim(text, "runs at full speed")).toBe("runs at **full** speed");
    expect(verbatim(text, "“…It weighs 45 kg. It is red…”")).toBe("It weighs 45 kg. It is red");
  });
  it("widens scraps to their sentence, and rejects inventions", () => {
    expect(verbatim(text, "45 kg")).toBe("It weighs 45 kg.");
    expect(verbatim(text, "It weighs 46 kg.")).toBeNull();
    expect(verbatim(text, "")).toBeNull();
    expect(verbatim(text, "full speed. It weighs")).toBeNull(); // not across lines
  });
});

describe("splitting", () => {
  it("loses nothing and keeps to the limit", () => {
    const sections = [{ title: "A", text: "x".repeat(50) }, { title: "B", text: Array.from({ length: 40 }, (_, i) => `Line ${i} says something.`).join("\n") }, { title: "C", text: "A long sentence here. ".repeat(80).trim() }];
    const parts = split(sections, 400);
    for (const p of parts) expect(p.reduce((n, x) => n + x.text.length, 0)).toBeLessThanOrEqual(400);
    const back = sections.map((_, i) => parts.flat().filter((p) => p.section === i).map((p) => p.text).join(""));
    back.forEach((b, i) => expect(b.replace(/\s/g, "")).toBe(sections[i].text.replace(/\s/g, "")));
  });
});

const st = (about: string, quote: string, section: number, type = "quantity") => ({ about, quote, section, type });
describe("choosing what to compare", () => {
  it("groups statements about the same thing, worded differently", () => {
    const items = [st("battery life of the sensor", "The battery lasts 12 months.", 0), st("shipping cost", "Shipping costs 5 euros.", 1), st("sensor battery replacement interval", "Replace the battery every 6 months.", 2), st("team size", "Four people work on it.", 3)];
    expect(relatedGroups(items, 10)).toEqual([[0, 2]]);
  });
  it("pairs different figures in the same unit first", () => {
    const items = [st("sampling rate of the Heron", "The sampler takes one sample every 15 minutes", 0), st("interval of the standard schedule", "In its standard schedule the sampler draws a sample every 20 minutes.", 2), st("battery life at standard schedule", "A charged battery pack runs the sampler for 18 days at the standard schedule", 4)];
    expect(relatedGroups(items, 10, 2)).toContainEqual([0, 1]);
  });
  it("finds the passages about a promise", () => {
    const s = [{ title: "Introduction", text: "Section 3 compares the cost of both designs." }, { title: "Design", text: "The frame is steel and bolted to the floor at four points." }, { title: "Cost", text: "The first design has a lower cost than the second, by about a third." }];
    expect(relatedPassages(s, st("cost comparison of designs", s[0].text, 0), 1, 900)[0].section).toBe("Cost");
  });
  it("names that aren't really different", () => {
    expect(distinctNames("control unit", "controller box", "")).toBe(true);
    for (const [a, b] of [["data set", "dataset"], ["pump", "pumps"], ["unit", "control unit"], ["PLC", "programmable logic controller"]]) expect(distinctNames(a, b, "")).toBe(false);
    expect(distinctNames("hub", "gateway", "The gateway (hub) is…")).toBe(false);
  });
});

/** A stand-in model that answers from a table, to test what code does with its answers. */
function fake(answers: Record<string, (prompt: string) => unknown>, kind = "ollama") {
  const calls: string[] = [];
  const backend = {
    config: { kind, label: "Fake" },
    nativeWeb: false,
    async generateJson<T>(req: JsonRequest<T>) {
      calls.push(req.name);
      return { data: (req.schema as z.ZodType<T>).parse(answers[req.name](req.prompt)), sources: [] };
    },
  } as unknown as Backend;
  return { backend, calls };
}

describe("the pipeline", () => {
  const sections = [{ title: "Intro", text: "The pump runs for 40 hours." }, { title: "Specs", text: "The pump runs for 60 hours." }];
  const extract = (p: string) => ({ facts: [{ type: "quantity", about: "pump running time", quote: p.includes("40") && p.includes("60") ? "The pump runs for 40 hours." : "" }, { type: "quantity", about: "pump running time", quote: "The pump runs for 60 hours." }, { type: "quantity", about: "pump running time", quote: "The pump runs for 99 hours." }], terms: [] });
  it("reports a confirmed contradiction with both quotes, and drops invented ones", async () => {
    const { backend } = fake({ check_extract: extract, check_compare: () => ({ conflicts: [{ a: 1, b: 2, why: "differ" }, { a: 2, b: 1, why: "same pair" }, { a: 1, b: 9, why: "no such number" }] }), check_confirm: () => ({ verdicts: [{ n: 1, reasoning: "", contradiction: true, explanation: "40 or 60 hours?" }, { n: 7, reasoning: "", contradiction: true, explanation: "" }] }) });
    const r = await checkDocument(backend, sections, "technical", () => {});
    expect(r.findings).toEqual([{ kind: "contradiction", explanation: "40 or 60 hours?", quotes: [{ section: 0, text: "The pump runs for 40 hours." }, { section: 1, text: "The pump runs for 60 hours." }] }]);
    expect(r.dropped).toBe(1);
  });
  it("drops what the second look rejects", async () => {
    const { backend } = fake({ check_extract: extract, check_compare: () => ({ conflicts: [{ a: 1, b: 2, why: "" }] }), check_confirm: () => ({ verdicts: [{ n: 1, reasoning: "", contradiction: false, explanation: "" }] }) });
    expect((await checkDocument(backend, sections, "technical", () => {})).findings).toEqual([]);
  });
  it("survives one bad answer, but reports a backend that never works", async () => {
    let n = 0;
    const long = Array.from({ length: 3 }, (_, i) => ({ title: `S${i}`, text: `${"Words and more words. ".repeat(150)}` }));
    const ok = fake({ check_extract: () => { if (n++ === 1) throw new Error("bad JSON"); return { facts: [], terms: [] }; } });
    expect((await checkDocument(ok.backend, long, "technical", () => {})).skipped).toBe(1);
    const down = fake({ check_extract: () => { throw new Error("not running"); } });
    await expect(checkDocument(down.backend, long, "technical", () => {})).rejects.toThrow("not running");
  });
  it("skips promises, conclusions and terms in creative writing", async () => {
    const { backend, calls } = fake({ check_extract: () => ({ facts: [{ type: "promise", about: "x", quote: "The pump runs for 40 hours." }], terms: ["The pump", "hours"] }) });
    await checkDocument(backend, sections, "creative", () => {});
    expect(calls).toEqual(["check_extract"]);
  });
});
