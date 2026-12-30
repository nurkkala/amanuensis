import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const root = mkdtempSync(join(tmpdir(), "amanuensis-e2e-"));
const docs = join(root, "documents");
mkdirSync(docs);
writeFileSync(
  join(docs, "My Notes.md"),
  "---\ntitle: Evidence trial\nreferences:\n  - id: smith\n    title: A study of parallelism\n    type: book\n---\n\n## Results\n\nThroughput rose 42% [@smith].\n\nSee @fig:missing.\n\n### Methods\n\nMore detail [@smith].\n",
);
writeFileSync(
  join(root, "settings.json"),
  JSON.stringify({
    backends: [{ id: "demo", kind: "demo", label: "Demo", model: "", baseUrl: "", command: "", apiKey: "" }],
    roles: { watcher: "demo", writer: "demo", researcher: "demo" },
    search: { provider: "none" },
    watch: { mode: "off" },
  }),
);
Object.assign(process.env, { AMANUENSIS_DOCS: docs, AMANUENSIS_DATA: root, PORT: "18987" });
await import("../server/index.js");
