// Backends that drive the `claude` and `codex` command-line tools as subprocesses,
// so writing help can run on a Claude or ChatGPT subscription instead of API billing.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { BackendConfig, StreamEvent } from "../../shared/schemas.js";
import { CLAUDE_MODELS, claudeDefault, codexDefault, codexModels } from "./cli-defaults.js";
import { extractJson, strictJsonSchema, validate } from "../json.js";
import { startGroup } from "../subprocess.js";
import { currentTrace } from "../trace.js";
import { claudeWindows, codexWindows, noteLimits } from "../usage.js";
import { cutOff, lines } from "./http.js";
import { transcript, type Backend, type JsonRequest, type JsonResult, type StreamRequest } from "./types.js";

// An empty working directory, so the CLIs don't pick up project files or instructions.
const WORKDIR = path.join(tmpdir(), "amanuensis-cli");
mkdirSync(WORKDIR, { recursive: true });

// Variables that would make a CLI bill a pay-per-token API instead of using the
// subscription it is logged in with. Amanuensis supports subscriptions only.
const API_CREDENTIALS = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE", "OPENAI_API_KEY", "CODEX_API_KEY"];

function childEnv() {
  const env = { ...process.env };
  for (const key of API_CREDENTIALS) delete env[key];
  // Let a nested `claude` run even when this server was started from Claude Code.
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  return env;
}

interface Proc {
  stdout: AsyncIterable<string>;
  done: Promise<{ code: number | null; stderr: string }>;
}

function run(command: string, args: string[], stdin: string, signal?: AbortSignal, timeoutMs = 10 * 60_000): Proc {
  signal?.throwIfAborted();
  const trace = currentTrace();
  trace?.command(command, args, stdin);
  const { child, stop } = startGroup(command, args, { cwd: WORKDIR, env: childEnv() });
  let stderr = "";
  child.stderr.on("data", (d) => {
    stderr += d.toString();
    trace?.set({ stderr: stderr.slice(-20_000) });
  });
  child.stdout.on("data", (d) => trace?.raw(d.toString()));
  signal?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, timeoutMs);
  const done = new Promise<{ code: number | null; stderr: string }>((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    };
    child.on("error", (err) => {
      finish();
      reject((err as NodeJS.ErrnoException).code === "ENOENT" ? new Error(`Can't find the \`${command}\` command. Is it installed and on PATH?`) : err);
    });
    child.on("close", (code) => {
      trace?.set({ exitCode: code });
      finish();
      resolve({ code, stderr });
    });
  });
  // Callers read the output before they wait for `done`, and a failure in between is not an unhandled one.
  done.catch(() => {});
  child.stdin.on("error", () => {}); // it stopped without reading everything; its exit code says why
  child.stdin.end(stdin);
  async function* output() {
    try {
      yield* lines(child.stdout as unknown as ReadableStream<Uint8Array>);
    } catch (err) {
      await done; // why it couldn't run says more than that its output broke off
      throw err;
    }
  }
  return { stdout: output(), done };
}

async function collect(proc: Proc): Promise<string> {
  let out = "";
  for await (const line of proc.stdout) out += line + "\n";
  const { code, stderr } = await proc.done;
  if (code !== 0) throw new Error(`exited with code ${code}: ${(stderr || out).trim().slice(-500)}`);
  return out;
}

async function version(command: string): Promise<string> {
  const proc = run(command, ["--version"], "", undefined, 15_000);
  return (await collect(proc)).trim();
}

/**
 * The model that answered, from a `claude -p` result's modelUsage. Claude Code also
 * uses a small helper model (Haiku) to digest fetched web pages, which can produce more
 * tokens than the main model, so helpers are set aside when another model is present.
 */
function mainModel(usage?: Record<string, { outputTokens?: number }>): string | undefined {
  let entries = Object.entries(usage ?? {});
  if (!entries.length) return undefined;
  const main = entries.filter(([name]) => !/haiku/i.test(name));
  if (main.length) entries = main;
  return entries.sort((a, b) => (b[1].outputTokens ?? 0) - (a[1].outputTokens ?? 0))[0][0];
}

/** Pull token usage out of a `claude -p` result message into the trace. */
function recordClaudeUsage(msg: any) {
  const u = msg?.usage;
  if (!u) return;
  currentTrace()?.set({
    usage: {
      input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
      output: u.output_tokens ?? 0,
      cached: u.cache_read_input_tokens ?? 0,
      costUsd: typeof msg.total_cost_usd === "number" ? msg.total_cost_usd : undefined,
      turns: msg.num_turns,
    },
  });
}

function recordCodexUsage(u: any) {
  currentTrace()?.set({ usage: { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cached: u.cached_input_tokens ?? 0 } });
}

// ---------------------------------------------------------------- claude

export class ClaudeCliBackend implements Backend {
  nativeWeb = true; // Claude Code has its own WebSearch and WebFetch tools
  constructor(public config: BackendConfig) {}

  private get cmd() {
    return this.config.command || "claude";
  }

  private baseArgs(system: string, web: boolean, effort: string) {
    const args = [
      "-p",
      "--system-prompt", system,
      "--no-session-persistence",
      "--strict-mcp-config",
      "--tools", web ? "WebSearch,WebFetch" : "",
    ];
    if (web) args.push("--allowedTools", "WebSearch", "WebFetch");
    if (this.config.model) args.push("--model", this.config.model);
    args.push("--effort", effort);
    return args;
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    const args = [
      ...this.baseArgs(req.system, req.web, req.effort),
      // Line by line, because only this format says how much of the subscription is used.
      "--output-format", "stream-json",
      "--verbose",
      "--json-schema", JSON.stringify(strictJsonSchema(req.schema)),
    ];
    const prompt = req.web ? `${req.prompt}\n\nSearch and read the web as needed before answering. Cite the pages you used.` : req.prompt;
    let out: string;
    try {
      out = await collect(run(this.cmd, args, prompt, req.signal));
    } catch (err) {
      throw new Error(`claude ${(err as Error).message}`);
    }
    let result: { is_error?: boolean; result?: string; structured_output?: unknown; modelUsage?: Record<string, { outputTokens?: number }> } | undefined;
    for (const line of out.split("\n")) {
      try {
        const msg = JSON.parse(line);
        if (msg.type === "result") result = msg;
        else if (msg.type === "rate_limit_event") noteLimits("claude-cli", claudeWindows(msg.rate_limit_info));
      } catch {
        /* not JSON */
      }
    }
    if (!result) throw new Error("claude finished without an answer.");
    recordClaudeUsage(result);
    if (result.is_error) throw new Error(`claude: ${result.result ?? "unknown error"}`);
    const value = result.structured_output ?? extractJson(result.result ?? "");
    return { data: validate(req.schema, value), sources: [], model: mainModel(result.modelUsage) };
  }

  async *streamText(req: StreamRequest): AsyncIterable<StreamEvent> {
    const args = [
      ...this.baseArgs(req.system, req.web, req.effort),
      "--output-format", "stream-json",
      "--verbose",
      "--include-partial-messages",
    ];
    const proc = run(this.cmd, args, transcript(req.messages), req.signal);
    let streamed = false;
    let finalText = "";
    let finished = false;
    for await (const line of proc.stdout) {
      let msg: any;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.type === "stream_event") {
        const ev = msg.event;
        if (ev?.type === "content_block_delta" && ev.delta?.type === "text_delta") {
          streamed = true;
          yield { type: "text", text: ev.delta.text };
        } else if (ev?.type === "content_block_start" && ev.content_block?.type === "tool_use") {
          const name = ev.content_block.name;
          yield { type: "status", text: name === "WebFetch" ? "Reading a source…" : "Searching the web…" };
        }
      } else if (msg.type === "assistant" && streamed) {
        // A new assistant turn after tool use: separate it from the previous text.
        yield { type: "text", text: "" };
      } else if (msg.type === "rate_limit_event") {
        noteLimits("claude-cli", claudeWindows(msg.rate_limit_info));
      } else if (msg.type === "result") {
        recordClaudeUsage(msg);
        const model = mainModel(msg.modelUsage);
        if (model) currentTrace()?.set({ model });
        if (msg.is_error) throw new Error(`claude: ${msg.result ?? "unknown error"}`);
        finalText = msg.result ?? "";
        finished = true;
      }
    }
    const { code, stderr } = await proc.done;
    if (code !== 0 && !finalText) throw new Error(`claude exited with code ${code}: ${stderr.trim().slice(-500)}`);
    if (!finished) throw cutOff("claude");
    if (!streamed && finalText) yield { type: "text", text: finalText };
  }

  async health() {
    try {
      const v = await version(this.cmd);
      return { ok: true, detail: `${v} (uses your Claude subscription or Claude Code login)`, models: Object.keys(CLAUDE_MODELS), about: CLAUDE_MODELS, defaultModel: claudeDefault() };
    } catch (err) {
      return { ok: false, detail: (err as Error).message, models: [] };
    }
  }
}

// ---------------------------------------------------------------- codex

export class CodexCliBackend implements Backend {
  nativeWeb = true; // `codex --search` enables its web search tool
  constructor(public config: BackendConfig) {}

  private get cmd() {
    return this.config.command || "codex";
  }

  private args(web: boolean, outFile: string, extra: string[]) {
    const args: string[] = [];
    if (web) args.push("--search");
    args.push("exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "--color", "never", "-C", WORKDIR, "-o", outFile);
    if (this.config.model) args.push("-m", this.config.model);
    args.push(...extra, "-");
    return args;
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    const id = randomUUID();
    const schemaFile = path.join(WORKDIR, `${id}.schema.json`);
    const outFile = path.join(WORKDIR, `${id}.out.txt`);
    writeFileSync(schemaFile, JSON.stringify(strictJsonSchema(req.schema)));
    const prompt = `${req.system}\n\n---\n\n${req.prompt}${req.web ? "\n\nSearch the web as needed before answering. Cite the pages you used." : ""}\n\nDo not run shell commands or edit files; just answer.`;
    try {
      // --json makes codex report its steps (searches, reasoning, usage) as JSONL events.
      const events = await collect(run(this.cmd, this.args(req.web, outFile, ["--json", "--output-schema", schemaFile]), prompt, req.signal));
      for (const line of events.split("\n")) {
        try {
          const ev = JSON.parse(line);
          if (ev.type === "turn.completed" && ev.usage) recordCodexUsage(ev.usage);
        } catch {
          /* not JSON */
        }
      }
      const text = readFileSync(outFile, "utf8");
      currentTrace()?.note(`Final message (from ${path.basename(outFile)}):\n${text}`);
      return { data: validate(req.schema, extractJson(text)), sources: [], model: this.config.model || codexDefault() };
    } catch (err) {
      throw new Error(`codex ${(err as Error).message}`);
    } finally {
      rmSync(schemaFile, { force: true });
      rmSync(outFile, { force: true });
    }
  }

  async *streamText(req: StreamRequest): AsyncIterable<StreamEvent> {
    const outFile = path.join(WORKDIR, `${randomUUID()}.out.txt`);
    const prompt = `${req.system}\n\n---\n\n${transcript(req.messages)}\n\nDo not run shell commands or edit files; just answer.`;
    const proc = run(this.cmd, this.args(req.web, outFile, ["--json"]), prompt, req.signal);
    const model = this.config.model || codexDefault();
    if (model) currentTrace()?.set({ model });
    let yielded = false;
    let finished = false;
    try {
      for await (const line of proc.stdout) {
        let ev: any;
        try {
          ev = JSON.parse(line);
        } catch {
          continue;
        }
        const item = ev.item ?? {};
        if (ev.type === "item.started" && /search/i.test(item.type ?? "")) {
          yield { type: "status", text: item.query ? `Searching: ${item.query}` : "Searching the web…" };
        } else if (ev.type === "item.completed" && item.type === "agent_message" && typeof item.text === "string") {
          yield { type: "text", text: (yielded ? "\n\n" : "") + item.text };
          yielded = true;
        } else if (ev.type === "turn.completed") {
          finished = true;
          if (ev.usage) recordCodexUsage(ev.usage);
        } else if (ev.type === "error" || ev.type === "turn.failed") {
          throw new Error(`codex: ${ev.message ?? ev.error?.message ?? "failed"}`);
        }
      }
      const { code, stderr } = await proc.done;
      if (yielded && !finished) throw cutOff("codex");
      if (!yielded) {
        let text = "";
        try {
          text = readFileSync(outFile, "utf8");
        } catch {
          /* no output file */
        }
        if (text) yield { type: "text", text };
        else if (code !== 0) throw new Error(`codex exited with code ${code}: ${stderr.trim().slice(-500)}`);
      }
    } finally {
      rmSync(outFile, { force: true });
    }
  }

  async health() {
    try {
      const v = await version(this.cmd);
      return { ok: true, detail: `${v} (uses your ChatGPT subscription or Codex login)`, ...codexModels(), defaultModel: codexDefault() };
    } catch (err) {
      return { ok: false, detail: (err as Error).message, models: [] };
    }
  }
}

/** Ask Codex how much of the subscription is used. This uses none of it. */
export async function readCodexLimits(command: string): Promise<void> {
  const { child, stop } = startGroup(command || "codex", ["app-server"], { cwd: WORKDIR, env: childEnv() });
  child.stderr.resume(); // nobody reads it
  const timer = setTimeout(stop, 15_000);
  const failed = new Promise<never>((_, reject) => child.on("error", reject));
  child.stdin.on("error", () => {}); // it may be gone already
  const send = (m: object) => child.stdin.write(`${JSON.stringify(m)}\n`);
  try {
    send({ id: 1, method: "initialize", params: { clientInfo: { name: "amanuensis", version: "0.1.0" } } });
    send({ method: "initialized" });
    send({ id: 2, method: "account/rateLimits/read" });
    const answer = async () => {
      for await (const line of lines(child.stdout as unknown as ReadableStream<Uint8Array>)) {
        let msg: any;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id === 2) return noteLimits("codex-cli", codexWindows(msg.result));
      }
    };
    await Promise.race([answer(), failed]);
  } finally {
    clearTimeout(timer);
    stop();
  }
}
