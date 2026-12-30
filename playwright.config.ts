import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.pw.ts",
  workers: 1,
  outputDir: join(tmpdir(), "amanuensis-playwright"),
  use: { baseURL: "http://127.0.0.1:18987", channel: process.env.CI ? undefined : "chrome", viewport: { width: 1440, height: 940 } },
  webServer: { command: "node --import tsx e2e/server.ts", url: "http://127.0.0.1:18987/api/docs" },
});
