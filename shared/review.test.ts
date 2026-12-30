import { it, expect } from "vitest";
import * as fc from "fast-check";
import { readDate, readNumber } from "./chart/table";
import { readFrontMatter, writeFrontMatter } from "../src/lib/frontmatter";
import { splitDocument } from "../server/export/frontmatter";

it("rejects ambiguous error bars, overflow and invalid dates", () => {
  expect(readNumber("5 V ± 200 mV")).toBeNull();
  expect(readNumber("5 V ± 0.2 V")?.error).toBe(0.2);
  expect(readNumber("5 × 10^500")).toBeNull();
  for (const date of ["2025-01-00", "2025-02-29", "2025-01-01 24:00", "2025-01-01 01:60"]) expect(readDate(date)).toBeNull();
  expect(readDate("2024-02-29")).toBe(Date.UTC(2024, 1, 29));
});
it("round trips front matter and keeps export boundaries consistent", () => {
  fc.assert(
    fc.property(fc.stringMatching(/^[a-zA-Z0-9 ]{1,50}$/), fc.boolean(), fc.boolean(), (body, metadata, windows) => {
      const text = (metadata ? "---\ntitle: Test\n...\n" : "---\n\n") + body + "\n\n---\n";
      const input = windows ? text.replaceAll("\n", "\r\n") : text;
      const parsed = readFrontMatter(input);
      expect(writeFrontMatter(parsed.source, new Map(), parsed.body)).toBe(input);
      expect(splitDocument(input).body.replaceAll("\r\n", "\n")).toBe(parsed.body);
    }),
  );
});
