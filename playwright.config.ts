import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Each run has its own server. A different port lets several runs share a computer.
const port = process.env.AMANUENSIS_E2E_PORT ?? "18987";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.pw.ts",
  workers: 1,
  // Lets --shard divide long files. One worker still runs the tests of a shard in order.
  fullyParallel: true,
  outputDir: join(tmpdir(), "amanuensis-playwright-" + port),
  use: { baseURL: "http://127.0.0.1:" + port, channel: process.env.CI ? undefined : "chrome", viewport: { width: 1440, height: 940 } },
  webServer: { command: "node --import tsx e2e/server.ts", url: "http://127.0.0.1:" + port + "/api/docs" },
});
