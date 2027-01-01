import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import type { Settings } from "../shared/schemas.js";

const dir = mkdtempSync(join(tmpdir(), "am-search-key-"));
process.env.AMANUENSIS_DATA = dir;
const { publicSettings, saveSettings } = await import("./settings.js");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const choose = (search: Partial<Settings["search"]>) => {
  const s = publicSettings();
  saveSettings({ ...s, search: { ...s.search, ...search } });
  return (JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")) as Settings).search.apiKey;
};

it("keeps a saved search key for the service it belongs to, and no other", () => {
  expect(choose({ provider: "brave", apiKey: "brave-key-1234" })).toBe("brave-key-1234");
  expect(choose({ scholarly: "off" })).toBe("brave-key-1234");
  expect(choose({ provider: "tavily" })).toBe("");
  expect(choose({ provider: "tavily", apiKey: "tavily-key" })).toBe("tavily-key");
});
