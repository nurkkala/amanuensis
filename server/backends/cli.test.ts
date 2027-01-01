import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { BackendConfig, StreamEvent } from "../../shared/schemas.js";
import { fakeCommand, liveServer } from "../live-server.js";
import { ClaudeCliBackend } from "./cli.js";

const dir = mkdtempSync(path.join(tmpdir(), "am-cli-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const config = (command: string): BackendConfig => ({ id: "cli", kind: "claude-cli", label: "Fake", model: "", baseUrl: "", apiKey: "", command });
const request = (content: string, signal?: AbortSignal) => ({ system: "", messages: [{ role: "user" as const, content }], web: false, effort: "low" as const, signal });
async function text(events: AsyncIterable<StreamEvent>) {
  let out = "";
  for await (const e of events) if (e.type === "text") out += e.text;
  return out;
}

describe("a command that can't do its job", () => {
  it("leaves the server running when it isn't installed", async () => {
    const server = await liveServer(path.join(dir, "not-installed"));
    try {
      for (let i = 0; i < 2; i++) {
        const [status] = await (await fetch(`${server.url}/api/backends/status`)).json();
        expect(status).toMatchObject({ ok: false, detail: expect.stringContaining("Is it installed") });
      }
    } catch (err) {
      throw new Error(`${(err as Error).message}\n${server.log()}`);
    } finally {
      await server.close();
    }
  }, 20_000);

  it("reports its own error when it stops before reading a long prompt", async () => {
    const command = fakeCommand(dir, "quits", `console.error("Not signed in."); process.exit(3);`);
    const long = "word ".repeat(400_000);
    await expect(text(new ClaudeCliBackend(config(command)).streamText(request(long)))).rejects.toThrow(/code 3: Not signed in/);
  });
});
