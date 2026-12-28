import { describe, expect, it } from "vitest";
import { diffDocs, diffSeq, diffWords, paragraphs } from "./diff";

const rebuild = (a: string, b: string) => {
  const runs = diffWords(a, b);
  return [runs.filter((r) => r.op !== "add").map((r) => r.text).join(""), runs.filter((r) => r.op !== "del").map((r) => r.text).join("")];
};

describe("diff", () => {
  it("always accounts for both sides exactly", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 300; i++) {
      const make = () => Array.from({ length: rnd(14) }, () => "abcd"[rnd(4)]);
      const [a, b] = [make(), make()];
      const s = diffSeq(a, b, i % 3 ? 1500 : 4);
      expect(s.flatMap((x) => (x.a === undefined ? [] : [a[x.a]]))).toEqual(a);
      expect(s.flatMap((x) => (x.b === undefined ? [] : [b[x.b]]))).toEqual(b);
      expect(s.every((x) => x.op !== "same" || a[x.a!] === b[x.b!])).toBe(true);
    }
  });
  it("finds the shortest edit", () => {
    expect(diffSeq([..."abcabba"], [..."cbabac"]).filter((s) => s.op !== "same")).toHaveLength(5);
  });
  it("marks words, not letters", () => {
    const [a, b] = ["The quick brown fox.", "The slow brown foxes."];
    expect(rebuild(a, b)).toEqual([a, b]);
    expect(diffWords(a, b)).toContainEqual({ op: "del", text: "quick" });
  });
  it("pairs an edited paragraph with its new self", () => {
    const out = diffDocs("One stays.\n\nTwo has some words in it.\n\nThree goes.", "One stays.\n\nBrand new.\n\nTwo has several words in it.");
    expect(out.map((b) => b.op)).toEqual(["same", "add", "change", "del"]);
  });
  it("keeps fenced code whole and front matter by line", () => {
    expect(paragraphs("---\ntitle: a\nmode: b\n---\n\nx\n\n```\n1\n\n2\n```\n\ny")).toEqual(["title: a", "mode: b", "x", "```\n1\n\n2\n```", "y"]);
  });
  it("copes with long, entirely different documents", () => {
    const doc = (p: string) => Array.from({ length: 3000 }, (_, i) => `${p}${i} ${p}`).join("\n\n");
    const t = Date.now();
    diffDocs(doc("a"), doc("b"));
    expect(Date.now() - t).toBeLessThan(3000);
  });
});
