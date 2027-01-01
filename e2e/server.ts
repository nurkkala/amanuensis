import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const root = mkdtempSync(join(tmpdir(), "amanuensis-e2e-"));
import { createServer } from "node:http";
import { once } from "node:events";
// Both sides of the release boundary are doubles. No provider account is used.
const mock = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  res.setHeader("content-type", "application/json");
  if (req.url === "/api/chat" && body.includes("PRIVATE OBJECT 789")) {
    res.end(
      JSON.stringify({
        message: { content: JSON.stringify({ lessons: [{ lesson: "Concurrency", topics: ["Load balancing"] }] }) },
        done: true,
      }) + "\n",
    );
  } else res.end("{}");
});
mock.listen(0, "127.0.0.1");
await once(mock, "listening");
const localhost = "http://127.0.0.1:" + (mock.address() as { port: number }).port;
const cli = join(root, "fixture.cjs");
writeFileSync(
  cli,
  `#!/usr/bin/env node
const args=process.argv.slice(2);
if(args.includes("--version")){console.log("1.0");process.exit(0)}
let body="";
process.stdin.on("data",c=>body+=c);
process.stdin.on("end",()=>{
 if(!body.includes("Concurrency")||!body.includes("Load balancing")||/PRIVATE|First idea|Desk test/i.test(body+args.join(" ")))process.exit(1);
 console.log(JSON.stringify({type:"result",structured_output:{questions:["What determines the balance?"],sources:[{kind:"Paper",title:"Test source",url:"https://example.org/paper",investigate:"Which tasks were measured?"}]}}));
});`,
  { mode: 0o700 },
);
const docs = join(root, "documents");
mkdirSync(docs);
writeFileSync(
  join(docs, "My Notes.md"),
  "---\ntitle: Evidence trial\nreferences:\n  - id: smith\n    title: A study of parallelism\n    type: book\n---\n\n## Results\n\nThroughput rose 42% [@smith].\n\nSee @fig:missing.\n\n### Methods\n\nMore detail [@smith].\n",
);
writeFileSync(
  join(root, "settings.json"),
  JSON.stringify({
    backends: [
      { id: "demo", kind: "demo", label: "Demo", model: "", baseUrl: "", command: "", apiKey: "" },
      { id: "local", kind: "ollama", label: "Fixture", model: "controlled", baseUrl: localhost, command: "", apiKey: "" },
      { id: "cloud", kind: "claude-cli", label: "Fixture CLI", model: "fixture", baseUrl: "", command: cli, apiKey: "" },
    ],
    roles: { watcher: "demo", writer: "demo", researcher: "demo" },
    search: { provider: "none" },
    watch: { mode: "off" },
  }),
);
Object.assign(process.env, { AMANUENSIS_DOCS: docs, AMANUENSIS_DATA: root, PORT: process.env.AMANUENSIS_E2E_PORT ?? "18987" });
await import("../server/index.js");
