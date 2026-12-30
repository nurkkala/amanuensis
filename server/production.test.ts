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
  const save = (scope: string) => ({ scope, rev: null, item: { id: scope, name: "test", at: 1, kind: "Rule", body: "Use " + scope } });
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
