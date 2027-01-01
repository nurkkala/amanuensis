// Run the browser tests as four groups at once, each with its own server.
// Build first. Extra arguments go to Playwright.
import { spawn } from "node:child_process";

const count = 4;
const started = performance.now();
const results = await Promise.all(
  Array.from({ length: count }, (_, i) => {
    const child = spawn("npx", ["playwright", "test", `--shard=${i + 1}/${count}`, "--reporter=dot", ...process.argv.slice(2)], {
      env: { ...process.env, AMANUENSIS_E2E_PORT: String(18987 + i) },
    });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    return new Promise((done) => {
      child.on("error", (error) => done({ code: 1, output: String(error) }));
      child.on("close", (code) => done({ code, output }));
    });
  }),
);
results.forEach(({ code, output }, i) => console.log(`\nGroup ${i + 1}: ${code === 0 ? "passed" : "failed"}\n${output.trim()}`));
console.log(`\n${Math.round((performance.now() - started) / 1000)} s`);
process.exitCode = results.every((r) => r.code === 0) ? 0 : 1;
