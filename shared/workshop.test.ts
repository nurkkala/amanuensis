import { it, expect } from "vitest";
import { computeDocument, quantities } from "./quantities";
import { analyze } from "../src/lib/reading";
import { compare } from "../src/lib/branches";
import { loopback, offlineSettings } from "../server/offline";
import { getSettings } from "../server/settings";
it("expands tables, math and chart values and preserves code", () => {
  const src = "---\nvariables:\n  x: 1 s + 25 ms\n---\n| {{x:4}} |\n${{x|number}}$\n```chart\n{{x:4|number}}\n```\n`{{x}}`\n~~~js\n{{x}}\n~~~";
  expect(computeDocument(src)).toContain("| 1.025 s |\n$1.02$\n```chart\n1.025\n```\n`{{x}}`\n~~~js\n{{x}}\n~~~");
});
it("rejects cycles, unknowns, mixed dimensions and invalid arithmetic", () => {
  for (const vars of [{ a: "b", b: "a" }, { a: "other" }, { a: "5 ms + 6 m" }, { a: "1/0" }, { a: "1e400" }, { a: "alert(1)" }])
    expect(() => quantities(vars)).toThrow();
});
it("keeps independent local edits and flags overlapping edits", () => {
  const base = "a\nb\nc\nd\n",
    branch = "a\nB\nc\nD\n",
    mine = "intro\na\nb\nc\nlocal\n";
  const parts = compare(base, mine, branch);
  expect(parts.map((p) => p.before).join("")).toBe(mine);
  expect(parts.map((p) => (p.conflict ? p.before : p.after)).join("")).toBe("intro\na\nB\nc\nlocal\n");
  expect(compare(base, branch, branch).every((p) => p.before === p.after)).toBe(true);
});
it("detects early uses, missing concepts and varying definitions across chapters", () => {
  const rows = analyze([
    { title: "B", order: 2, body: "Threads: independent tasks." },
    { title: "A", order: 1, body: "Requires: Threads, Queues" },
    { title: "C", order: 3, body: "Threads: units of execution." },
  ]);
  expect(rows[0].notes.join(" ")).toMatch(/Missing definition.*refresher/);
  expect(rows[0].links[0].to).toBe(1);
  expect(rows[2].notes[0]).toContain("Compare definitions");
});
it("restricts offline settings to local HTTP models and demo", () => {
  const before = getSettings(),
    after = offlineSettings(before);
  expect(after.backends.every((b) => b.kind === "demo" || loopback(b.baseUrl))).toBe(true);
  expect(after.search.provider).toBe("none");
  expect(loopback("https://localhost.example.org")).toBe(false);
  expect(loopback("http://127.0.0.1:1234")).toBe(true);
});

it("cancels a pending request even after returning to the same file", async () => {
  const { documentSignal, renewSession } = await import("../src/lib/session");
  const ctl = new AbortController();
  const visit = documentSignal(ctl.signal);
  renewSession();
  renewSession();
  expect(visit.aborted).toBe(true);
  expect(documentSignal().aborted).toBe(false);
  expect(ctl.signal.aborted).toBe(false);
});
it("traces only actual formula dependencies and expanded references", () => {
  const q = quantities({ms: 1, delay: "4 ms", total: "delay + delay"});
  expect([...q.dependencies.get("delay")!]).toEqual([]);
  expect([...q.dependencies.get("total")!]).toEqual(["delay"]);
  const uses: string[] = [];
  computeDocument("---\nvariables:\n  x: 1\n---\n## Trace {.lab}\n`{{x}}`\n~~~js\n{{x}}\n~~~\n~~~chart\n{{x|number}}\n~~~",
    (key, section) => uses.push(section + "/" + key));
  expect(uses).toEqual(["Trace/x"]);
});
it("ignores planning comments in the reading graph and hides heading markup", () => {
  const rows = analyze([{title:"Lesson", order:1, body:"## Start {.lesson}\n<!-- intent: mention concurrency -->\n### Trace\nConcurrency means overlap."}]);
  expect(rows[0]).toMatchObject({title:"Start",links:[]});
});
