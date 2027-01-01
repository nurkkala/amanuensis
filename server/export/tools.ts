// Finding and running the programs an export needs: Pandoc, a PDF engine, a Chromium browser.
import { spawn } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PANDOC_MINIMUM, type PdfEngine } from "../../shared/export.js";

export interface RunResult {
  code: number | null;
  stdout: Buffer;
  stderr: string;
}

export interface RunOptions {
  cwd: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  input?: string;
  env?: Record<string, string>;
  /** Stop waiting (and stop the program) once this shows up on stderr. */
  doneWhen?: RegExp;
}

const MAX_OUTPUT = 300 * 1024 * 1024;

/** Only what the tools need: nothing secret, and nothing that changes how they behave. */
function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["PATH", "HOME", "USERPROFILE", "SystemRoot", "WINDIR", "TMPDIR", "TEMP", "TMP", "LOCALAPPDATA", "APPDATA", "ProgramFiles", "ProgramFiles(x86)", "DISPLAY", "FONTCONFIG_FILE", "FONTCONFIG_PATH", "TECTONIC_CACHE_DIR"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return { ...env, LANG: "en_US.UTF-8", ...extra };
}

/** Run a program with an argument list (never a shell), a time limit, and its whole process group stopped at the end. */
export function run(command: string, args: string[], opts: RunOptions): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(Object.assign(new Error("Cancelled"), { name: "AbortError" }));
    const grouped = process.platform !== "win32";
    const child = spawn(command, args, { cwd: opts.cwd, env: cleanEnv(opts.env), shell: false, windowsHide: true, detached: grouped, stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    let size = 0;
    let stderr = "";
    let failure: Error | null = null;
    let done = false;
    const stop = () => {
      try {
        if (grouped && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        /* already gone */
      }
    };
    const name = path.basename(command).replace(/\.exe$/i, "");
    const timer = setTimeout(() => {
      failure = new Error(`${name} took too long and was stopped.`);
      stop();
    }, opts.timeoutMs ?? 60_000);
    const onAbort = () => {
      failure = Object.assign(new Error("Cancelled"), { name: "AbortError" });
      stop();
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (d: Buffer) => {
      size += d.length;
      if (size > MAX_OUTPUT) {
        failure = new Error(`${name} produced too much output.`);
        stop();
      } else out.push(d);
    });
    child.stderr.setEncoding("utf8").on("data", (d: string) => {
      if (stderr.length < 400_000) stderr += d;
      if (opts.doneWhen?.test(stderr)) {
        done = true;
        stop();
      }
    });
    const finish = () => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
    };
    child.on("error", (err) => {
      finish();
      reject(err);
    });
    child.on("close", (code) => {
      finish();
      if (failure) reject(failure);
      else resolve({ code: done ? 0 : code, stdout: Buffer.concat(out), stderr });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(opts.input ?? "");
  });
}

// ------------------------------------------------------------------ finding programs

const EXTRA_DIRS = process.platform === "win32" ? [] : ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/Library/TeX/texbin", path.join(os.homedir(), ".local/bin"), path.join(os.homedir(), ".cargo/bin")];

function isExecutable(file: string) {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

export function findProgram(name: string): string | null {
  const names = process.platform === "win32" ? [`${name}.exe`] : [name];
  for (const dir of [...(process.env.PATH ?? "").split(path.delimiter), ...EXTRA_DIRS]) {
    if (!path.isAbsolute(dir)) continue;
    for (const n of names) if (isExecutable(path.join(dir, n))) return path.join(dir, n);
  }
  return null;
}

/** Chrome, Edge, Chromium or Brave. AMANUENSIS_CHROME names another one. */
export function findChrome(): string | null {
  const own = process.env.AMANUENSIS_CHROME;
  if (own) return isExecutable(own) ? own : null;
  if (process.platform === "darwin") {
    for (const app of ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"])
      for (const base of ["/Applications", path.join(os.homedir(), "Applications")]) {
        const file = `${base}/${app}.app/Contents/MacOS/${app}`;
        if (isExecutable(file)) return file;
      }
    return null;
  }
  if (process.platform === "win32") {
    for (const base of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA])
      for (const rel of ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe", "Chromium\\Application\\chrome.exe"])
        if (base && isExecutable(path.join(base, rel))) return path.join(base, rel);
    return null;
  }
  for (const n of ["google-chrome", "google-chrome-stable", "microsoft-edge", "chromium", "chromium-browser", "brave-browser"]) {
    const file = findProgram(n);
    if (file) return file;
  }
  return null;
}

export const ENGINE_LABEL: Record<PdfEngine, string> = {
  typst: "Typst",
  tectonic: "LaTeX (Tectonic)",
  xelatex: "LaTeX (XeLaTeX)",
  chrome: "Chrome",
  weasyprint: "WeasyPrint",
};

export function engineLabel(id: PdfEngine): string {
  if (id !== "chrome") return ENGINE_LABEL[id];
  const file = findChrome() ?? "";
  return /edge/i.test(file) ? "Microsoft Edge" : /chromium/i.test(file) ? "Chromium" : /brave/i.test(file) ? "Brave" : "Google Chrome";
}

export const findEngine = (id: PdfEngine) => (id === "chrome" ? findChrome() : findProgram(id));

/** Best first. WeasyPrint comes last because it can't lay out equations as well as a browser. */
export function findEngines(): PdfEngine[] {
  return (["typst", "tectonic", "xelatex", "chrome", "weasyprint"] as const).filter((e) => findEngine(e));
}

let pandocCache: { file: string; version: string; at: number } | null = null;

export async function findPandoc(): Promise<{ file: string; version: string; tooOld: boolean } | null> {
  const own = process.env.AMANUENSIS_PANDOC;
  const file = own ? (isExecutable(own) ? own : null) : findProgram("pandoc");
  if (!file) return null;
  if (pandocCache?.file !== file || Date.now() - pandocCache.at > 60_000) {
    const { stdout } = await run(file, ["--version"], { cwd: os.tmpdir(), timeoutMs: 15_000 });
    pandocCache = { file, version: stdout.toString().match(/pandoc\S*\s+([\d.]+)/)?.[1] ?? "0", at: Date.now() };
  }
  return { file, version: pandocCache.version, tooOld: pandocTooOld(pandocCache.version) };
}

/** The cross-reference filter calls pandoc.Caption, which older releases lack. */
export function pandocTooOld(version: string): boolean {
  const found = version.split(".").map(Number);
  const needed = PANDOC_MINIMUM.split(".").map(Number);
  for (let i = 0; i < needed.length; i++) if ((found[i] || 0) !== needed[i]) return (found[i] || 0) < needed[i];
  return false;
}

// ------------------------------------------------------------------ headless Chrome

/** Offline, with a throwaway profile, so it never touches the author's own browser session. */
export function chromeArgs(profile: string, extra: string[], page: string): string[] {
  return [
    "--headless",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-default-apps",
    "--mute-audio",
    "--use-mock-keychain",
    "--password-store=basic",
    "--host-resolver-rules=MAP * ~NOTFOUND",
    `--user-data-dir=${profile}`,
    ...extra,
    page,
  ];
}

export async function printWithChrome(chrome: string, dir: string, html: string, pdf: string, signal?: AbortSignal) {
  const profile = path.join(dir, "chrome-print");
  const args = chromeArgs(
    profile,
    // (Printing needs Chrome's own scripting; the page's policy blocks any in the document.)
    ["--no-pdf-header-footer", "--generate-pdf-document-outline", `--print-to-pdf=${path.join(dir, pdf)}`],
    pathToFileURL(path.join(dir, html)).href,
  );
  // Chrome sometimes lingers after writing the file, so go by what it says it has written.
  const result = await run(chrome, args, { cwd: dir, signal, timeoutMs: 90_000, doneWhen: /\d+ bytes written to file/ });
  await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  return result;
}
