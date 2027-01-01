// Command-line programs that can be stopped for certain: each runs in a process group of its
// own, with everything it starts, and none outlives the server.
import { spawn } from "node:child_process";

/** How long a program has to tidy up after being asked to stop. */
const GRACE_MS = 1500;

const running = new Set<() => void>();

export function startGroup(command: string, args: string[], opts: { cwd: string; env: NodeJS.ProcessEnv }) {
  const grouped = process.platform !== "win32";
  const child = spawn(command, args, { ...opts, shell: false, windowsHide: true, detached: grouped, stdio: ["pipe", "pipe", "pipe"] });
  const send = (signal: NodeJS.Signals) => {
    try {
      if (grouped && child.pid) process.kill(-child.pid, signal);
      else child.kill(signal);
    } catch {
      /* already gone */
    }
  };
  /** Stop it at once. */
  const kill = () => send("SIGKILL");
  let force: ReturnType<typeof setTimeout> | undefined;
  /** Ask it to stop, and make it if it doesn't. */
  const stop = () => {
    if (force) return;
    force = setTimeout(kill, GRACE_MS);
    send("SIGTERM");
  };
  if (child.pid) running.add(kill);
  child.once("close", () => {
    running.delete(kill);
    if (!force) return;
    clearTimeout(force);
    kill(); // whatever it started may have stayed behind
  });
  return { child, stop, kill };
}

/** Programs in their own groups don't hear a terminal's Ctrl+C, so the server stops them as it goes. */
export function stopProgramsOnExit() {
  process.on("exit", () => running.forEach((kill) => kill()));
  for (const [signal, number] of [["SIGHUP", 1], ["SIGINT", 2], ["SIGTERM", 15]] as const) process.on(signal, () => process.exit(128 + number));
}
