import { it, expect, afterAll, vi } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const dir = mkdtempSync(join(tmpdir(), "am-records-"));
process.env.AMANUENSIS_DOCS = dir;
process.env.AMANUENSIS_DATA = join(dir, "data");
for (const id of ["one", "two", "three"]) {
  writeFileSync(join(dir, id + ".md"), "# " + id);
  if (id !== "three") {
    const side = join(dir, ".amanuensis", id);
    mkdirSync(side, { recursive: true });
    writeFileSync(join(side, "project.json"), JSON.stringify({ project: "shared", order: 1 }));
  }
}
afterAll(() => rmSync(dir, { recursive: true, force: true }));
it("reopens persisted entries with correct scopes and rejects outdated edits", async () => {
  const { records } = await import("./routes/production");
  const save = (scope: string) => ({
    scope,
    rev: null,
    item: { id: scope, name: "test", at: 1, kind: "Rule", body: "Use " + scope },
  });
  for (const scope of ["Document", "Project", "Global"]) records("one", save(scope));
  vi.resetModules();
  const reopened = await import("./routes/production");
  expect(reopened.memory("one")).toContain("Use Document");
  expect(reopened.memory("two")).toContain("Use Project");
  expect(reopened.memory("two")).not.toContain("Use Document");
  expect(reopened.memory("three")).toBe("Global · Use Global");
  expect(() => reopened.records("two", save("Project"))).toThrow(/Newer/);
  const current = reopened.records("one").Global!;
  reopened.records("one", { ...save("Global"), rev: current.rev, item: { ...current.items[0], disabled: true } });
  expect(reopened.memory("three")).toBe("");
});
it("preflights the entire project, saves history and checks undo against current text", async () => {
  const { batch } = await import("./routes/batch");
  const { readDoc, revision, saveDoc } = await import("./docs");
  const edits = ["one", "two"].map((id) => ({ id, before: "# " + id, after: "# revised " + id + "\n" }));
  expect(() => batch("one", { edits: [edits[0], { ...edits[1], before: "stale" }] })).toThrow();
  expect(readDoc("one")).toBe("# one");
  expect(() => batch("one", { edits: [edits[0], { id: "three", before: "# three", after: "# other" }] })).toThrow();
  batch("one", { edits });
  expect(readDoc("two")).toBe(edits[1].after);
  const undo = revision(JSON.stringify(edits.map((e) => ({ id: e.id, before: e.after, after: e.before }))));
  batch("one", { undo });
  expect(readDoc("two")).toBe("# two");
  batch("one", { edits });
  saveDoc("two", { markdown: "newer" });
  expect(() => batch("one", { undo })).toThrow(/changed/);
  expect(readDoc("one")).toBe(edits[0].after);
});
it("merges independent review decisions across browser sessions", async () => {
  const { reviewDecisions } = await import("./routes/production");
  reviewDecisions("one", { key: "xz2", status: "Resolved" });
  reviewDecisions("one", { key: "2", status: "Dismissed" });
  expect(reviewDecisions("one")).toEqual({ xz2: "Resolved", "2": "Dismissed" });
});
