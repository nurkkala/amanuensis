// For tests: the real server as its own process, on a random port, with folders and settings
// that are thrown away. Its only backend is a command the test supplies.
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/** A stand-in for a command-line tool: a Node script that can be run by its path. */
export function fakeCommand(dir: string, name: string, script: string): string {
  const file = path.join(dir, name);
  writeFileSync(file, `#!${process.execPath}\n${script}`);
  chmodSync(file, 0o755);
  return file;
}

export async function liveServer(command: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "am-live-"));
  const data = path.join(dir, "data");
  mkdirSync(data);
  const backend = { id: "cli", kind: "claude-cli", label: "Fake", model: "", baseUrl: "", apiKey: "", command };
  const roles = { watcher: "cli", researcher: "cli", writer: "cli" };
  writeFileSync(path.join(data, "settings.json"), JSON.stringify({ backends: [backend], roles, search: { provider: "none", scholarly: "off" } }));
  const child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
    env: { ...process.env, PORT: "0", NODE_ENV: "development", AMANUENSIS_DOCS: path.join(dir, "documents"), AMANUENSIS_DATA: data, AMANUENSIS_OFFLINE: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  const ended = new Promise<void>((r) => child.once("exit", () => r()));
  const url = await new Promise<string>((resolve, reject) => {
    const read = (d: Buffer) => {
      log += d;
      const at = log.match(/server on (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
      if (at) resolve(at);
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    void ended.then(() => reject(new Error(`The server stopped:\n${log}`)));
  });
  return {
    url,
    log: () => log,
    /** Ask it to stop, as a terminal or a supervisor would, and wait until it has. */
    stop: async (signal: NodeJS.Signals = "SIGTERM") => {
      child.kill(signal);
      await ended;
    },
    close: async () => {
      child.kill("SIGKILL");
      await ended;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
