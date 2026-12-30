import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const dir = mkdtempSync(join(tmpdir(), "amanuensis-benchmark-"));
process.env.AMANUENSIS_DOCS = dir;
try {
  const { listDocs } = await import("../server/docs.js");
  for (let i = 0; i < 500; i++) writeFileSync(join(dir, i + ".md"), "---\ntitle: Sample\nmode: general\n---\n" + "word ".repeat(5000));
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    const docs = listDocs();
    const elapsed = performance.now() - start;
    assert.equal(docs.length, 500);
    assert.ok(docs.every((d) => d.words === 5000));
    console.log(i ? "Warm" : "Cold", elapsed.toFixed(1), "ms");
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
