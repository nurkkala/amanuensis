import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { BackendConfig, StreamEvent } from "../../shared/schemas.js";
import { fakeCommand, liveServer } from "../live-server.js";
import { ClaudeCliBackend, CodexCliBackend } from "./cli.js";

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

describe("a command that ignores being asked to stop", () => {
  const pidFile = path.join(dir, "pids");
  const helper = `process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);`;
  const stubborn = fakeCommand(
    dir,
    "stubborn",
    `process.on("SIGTERM", () => {});
const helper = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(helper)}], { stdio: "inherit" });
require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, process.pid + " " + helper.pid);
setInterval(() => {}, 1000);`,
  );
  /** The command and the helper it started, once both are running. */
  const started = () => vi.waitFor(() => { const pids = readFileSync(pidFile, "utf8").split(" ").map(Number); expect(pids).toHaveLength(2); return pids; }, 5000);
  const alive = (pid: number) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  const gone = (pids: number[]) => vi.waitFor(() => expect(pids.filter(alive)).toEqual([]), 5000);
  let pids: number[] = [];
  afterEach(() => {
    for (const pid of pids.filter(alive)) process.kill(pid, "SIGKILL");
    rmSync(pidFile, { force: true });
  });

  it("is stopped when the request is canceled, with everything it started", async () => {
    const ctl = new AbortController();
    const reply = text(new ClaudeCliBackend(config(stubborn)).streamText(request("Hi", ctl.signal))).catch(() => "stopped");
    pids = await started();
    ctl.abort();
    await gone(pids);
    expect(await reply).toBe("stopped");
  }, 15_000);

  it("never starts for a request that was already canceled", async () => {
    pids = [];
    await expect(text(new ClaudeCliBackend(config(stubborn)).streamText(request("Hi", AbortSignal.abort())))).rejects.toThrow(/abort/i);
  });

  it.each(["SIGTERM", "SIGINT"] as const)("doesn't outlive the server (%s)", async (signal) => {
    const server = await liveServer(stubborn);
    try {
      void fetch(`${server.url}/api/backends/status`).catch(() => {});
      pids = await started();
      await server.stop(signal);
      await gone(pids);
    } finally {
      await server.close();
    }
  }, 20_000);
});

describe("an answer that stops before its end", () => {
  const says = (...events: object[]) => `process.stdin.resume().on("end", () => { for (const e of ${JSON.stringify(events)}) console.log(JSON.stringify(e)); });`;
  const part = { type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Half an" } } };
  const message = { type: "item.completed", item: { type: "agent_message", text: "Half an" } };

  it("is an error from Claude Code", async () => {
    const ask = (name: string, ...events: object[]) => text(new ClaudeCliBackend(config(fakeCommand(dir, name, says(...events)))).streamText(request("Hi")));
    await expect(ask("claude-cut", part)).rejects.toThrow("before the answer was finished");
    expect(await ask("claude-whole", part, { type: "result", result: "Half an" })).toBe("Half an");
  });
  it("is an error from Codex", async () => {
    const ask = (name: string, ...events: object[]) => text(new CodexCliBackend({ ...config(fakeCommand(dir, name, says(...events))), kind: "codex-cli" }).streamText(request("Hi")));
    await expect(ask("codex-cut", message)).rejects.toThrow("before the answer was finished");
    expect(await ask("codex-whole", message, { type: "turn.completed" })).toBe("Half an");
  });
});
