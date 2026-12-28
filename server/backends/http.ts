import type { BackendConfig, StreamEvent } from "../../shared/schemas.js";
import { extractJson, strictJsonSchema, validate } from "../json.js";
import { currentTrace } from "../trace.js";
import type { Backend, ChatTurn, JsonRequest, JsonResult, StreamRequest } from "./types.js";

/** fetch() that records the request and (for non-streamed bodies) the response behind the scenes. */
async function tracedFetch(url: string, init: RequestInit & { body: string }, streamed = false): Promise<Response> {
  const t = currentTrace();
  t?.set({ command: `${init.method ?? "GET"} ${url}`, stdin: prettyJson(init.body) });
  const res = await fetch(url, init);
  if (t && !streamed) {
    const text = await res.clone().text();
    t.raw(`HTTP ${res.status}\n${prettyJson(text)}`);
  } else if (t) t.raw(`HTTP ${res.status} (streaming)\n`);
  return res;
}

function prettyJson(s: string) {
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}

/** Yield complete lines from a streaming fetch body. */
export async function* lines(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).replace(/\r$/, "");
      buffer = buffer.slice(nl + 1);
      if (line) yield line;
    }
  }
  if (buffer.trim()) yield buffer;
}

function trimSlash(url: string) {
  return url.replace(/\/+$/, "");
}

async function failure(res: Response, what: string): Promise<Error> {
  const body = await res.text().catch(() => "");
  return new Error(`${what} returned ${res.status}: ${body.slice(0, 300)}`);
}

function jsonInstruction(req: JsonRequest<unknown>) {
  return `${req.prompt}\n\nRespond with a single JSON object only, matching this JSON Schema:\n${JSON.stringify(strictJsonSchema(req.schema))}`;
}

// ---------------------------------------------------------------- Ollama

/**
 * Context window requested from Ollama. Without it Ollama uses a small default and
 * silently drops the start of long prompts (evidence, whole documents). It is kept
 * constant because changing num_ctx between requests makes Ollama reload the model.
 */
const OLLAMA_NUM_CTX = Number(process.env.AMANUENSIS_OLLAMA_CTX) || 32768;

export class OllamaBackend implements Backend {
  nativeWeb = false;
  private capabilities: Promise<string[]> | null = null;
  constructor(public config: BackendConfig) {}

  private get base() {
    return trimSlash(this.config.baseUrl || "http://localhost:11434");
  }

  /** What the model supports ("thinking", "tools"…), from /api/show, looked up once. */
  private caps(): Promise<string[]> {
    this.capabilities ??= fetch(`${this.base}/api/show`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: this.config.model }),
      signal: AbortSignal.timeout(5000),
    })
      .then((r) => (r.ok ? r.json() : {}))
      .then((b: { capabilities?: string[] }) => b.capabilities ?? [])
      .catch(() => {
        this.capabilities = null; // try again next time
        return [];
      });
    return this.capabilities;
  }

  /**
   * Thinking is off unless the backend's "Let the model think" setting is on. In testing,
   * Gemma 4 12B with thinking took 3–10× longer for the same answers, and on long
   * evidence prompts it could loop in its reasoning for minutes without answering.
   * Even when on, quick paragraph reviews skip it.
   */
  private async think(effort: string): Promise<{ think?: boolean }> {
    if (!(await this.caps()).includes("thinking")) return {};
    return { think: !!this.config.think && effort !== "low" };
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    // Streamed, so a long think doesn't trip fetch's 5-minute wait for response headers,
    // and so progress shows behind the scenes.
    const res = await tracedFetch(`${this.base}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: req.signal,
      body: JSON.stringify({
        model: this.config.model,
        stream: true,
        format: strictJsonSchema(req.schema), // Ollama constrains decoding to the schema
        ...(await this.think(req.effort)),
        options: { temperature: 0.2, num_ctx: OLLAMA_NUM_CTX },
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: jsonInstruction(req) },
        ],
      }),
    }, true);
    if (!res.ok || !res.body) throw await failure(res, "Ollama");
    let content = "";
    const t = currentTrace();
    for await (const line of lines(res.body)) {
      const chunk = JSON.parse(line) as { message?: { content?: string; thinking?: string }; error?: string; done?: boolean; prompt_eval_count?: number; eval_count?: number };
      if (chunk.error) throw new Error(`Ollama: ${chunk.error}`);
      if (chunk.message?.thinking) t?.raw(chunk.message.thinking);
      if (chunk.message?.content) {
        content += chunk.message.content;
        t?.output(chunk.message.content);
      }
      if (chunk.done && chunk.prompt_eval_count !== undefined) {
        t?.set({ usage: { input: chunk.prompt_eval_count, output: chunk.eval_count ?? 0, cached: 0 } });
        if (chunk.prompt_eval_count >= OLLAMA_NUM_CTX - 64) t?.note(`The prompt filled the ${OLLAMA_NUM_CTX}-token context window, so Ollama may have dropped its beginning.`);
      }
    }
    return { data: validate(req.schema, extractJson(content)), sources: [], model: this.config.model };
  }

  async *streamText(req: StreamRequest): AsyncIterable<StreamEvent> {
    const res = await tracedFetch(`${this.base}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: req.signal,
      body: JSON.stringify({
        model: this.config.model,
        stream: true,
        ...(await this.think(req.effort)),
        options: { num_ctx: OLLAMA_NUM_CTX },
        messages: [{ role: "system", content: req.system }, ...req.messages],
      }),
    }, true);
    if (!res.ok || !res.body) throw await failure(res, "Ollama");
    let thinking = false;
    for await (const line of lines(res.body)) {
      currentTrace()?.raw(line + "\n");
      const chunk = JSON.parse(line) as { message?: { content?: string; thinking?: string }; error?: string };
      if (chunk.error) throw new Error(`Ollama: ${chunk.error}`);
      if (chunk.message?.thinking && !thinking) {
        thinking = true;
        yield { type: "status", text: "Thinking…" };
      }
      if (chunk.message?.content) yield { type: "text", text: chunk.message.content };
    }
  }

  async health() {
    try {
      const res = await fetch(`${this.base}/api/tags`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return { ok: false, detail: `Ollama returned ${res.status}`, models: [] };
      const body = (await res.json()) as { models?: { name: string }[] };
      const models = (body.models ?? []).map((m) => m.name);
      const has = !this.config.model || models.includes(this.config.model) || models.includes(`${this.config.model}:latest`);
      return {
        ok: has,
        detail: has ? `Ollama at ${this.base}` : `Model "${this.config.model}" is not pulled. Run: ollama pull ${this.config.model}`,
        models,
      };
    } catch {
      return { ok: false, detail: `Can't reach Ollama at ${this.base}. Is \`ollama serve\` running?`, models: [] };
    }
  }
}

// ---------------------------------------------------- OpenAI-compatible (oMLX, LM Studio, vLLM…)

export class OpenAICompatBackend implements Backend {
  nativeWeb = false;
  constructor(public config: BackendConfig) {}

  private get base() {
    const base = trimSlash(this.config.baseUrl || "http://localhost:8000/v1");
    assertLocal(base);
    return base;
  }

  private headers() {
    const h: Record<string, string> = { "content-type": "application/json" };
    if (this.config.apiKey) h.authorization = `Bearer ${this.config.apiKey}`;
    return h;
  }

  private async complete(messages: { role: string; content: string }[], signal: AbortSignal | undefined, responseFormat?: unknown) {
    const res = await tracedFetch(`${this.base}/chat/completions`, {
      method: "POST",
      headers: this.headers(),
      signal,
      body: JSON.stringify({
        model: this.config.model,
        messages,
        temperature: 0.2,
        ...(responseFormat ? { response_format: responseFormat } : {}),
      }),
    });
    return res;
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    const messages = [
      { role: "system", content: req.system },
      { role: "user", content: jsonInstruction(req) },
    ];
    const format = { type: "json_schema", json_schema: { name: req.name, strict: true, schema: strictJsonSchema(req.schema) } };
    let res = await this.complete(messages, req.signal, format);
    // Not every local server implements json_schema; fall back to prompt-only JSON.
    if (res.status === 400 || res.status === 422) {
      currentTrace()?.note("The server rejected json_schema output; retrying with prompt-only JSON.");
      res = await this.complete(messages, req.signal);
    }
    if (!res.ok) throw await failure(res, this.config.label);
    const body = (await res.json()) as { model?: string; choices?: { message?: { content?: string } }[] };
    const text = body.choices?.[0]?.message?.content ?? "";
    return { data: validate(req.schema, extractJson(stripThinking(text))), sources: [], model: body.model || this.config.model || undefined };
  }

  async *streamText(req: StreamRequest): AsyncIterable<StreamEvent> {
    const res = await tracedFetch(`${this.base}/chat/completions`, {
      method: "POST",
      headers: this.headers(),
      signal: req.signal,
      body: JSON.stringify({
        model: this.config.model,
        stream: true,
        messages: [{ role: "system", content: req.system }, ...req.messages],
      }),
    }, true);
    if (!res.ok || !res.body) throw await failure(res, this.config.label);
    const think = new ThinkFilter();
    for await (const line of lines(res.body)) {
      currentTrace()?.raw(line + "\n");
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") break;
      const chunk = JSON.parse(data) as { choices?: { delta?: { content?: string } }[] };
      const text = think.push(chunk.choices?.[0]?.delta?.content ?? "");
      if (text) yield { type: "text", text };
    }
  }

  async health() {
    try {
      assertLocal(this.config.baseUrl || "http://localhost:8000/v1");
    } catch (err) {
      return { ok: false, detail: (err as Error).message, models: [] };
    }
    try {
      const res = await fetch(`${this.base}/models`, { headers: this.headers(), signal: AbortSignal.timeout(3000) });
      if (res.status === 401 || res.status === 403)
        return { ok: false, detail: `${this.config.label} at ${this.base} is running but needs an API key (set one below)`, models: [] };
      if (!res.ok) return { ok: false, detail: `${this.config.label} returned ${res.status}`, models: [] };
      const body = (await res.json()) as { data?: { id: string }[] };
      const models = (body.data ?? []).map((m) => m.id);
      const has = !this.config.model || models.includes(this.config.model);
      return {
        ok: has,
        detail: has ? `${this.config.label} at ${this.base}` : `Model "${this.config.model}" isn't served at ${this.base}`,
        models,
      };
    } catch {
      return { ok: false, detail: `Can't reach ${this.config.label} at ${this.base}`, models: [] };
    }
  }
}

/**
 * Amanuensis supports subscriptions and local models only, not pay-per-token cloud APIs,
 * so OpenAI-compatible backends must point at this machine or the local network.
 */
export function assertLocal(base: string) {
  let host: string;
  try {
    host = new URL(base).hostname;
  } catch {
    throw new Error(`Invalid base URL: ${base}`);
  }
  const local =
    host === "localhost" ||
    host.endsWith(".local") ||
    host === "[::1]" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host); // Tailscale
  if (!local) throw new Error(`${host} is not a local server. Only local and LAN servers are supported (no cloud APIs).`);
}

/** Drop <think>…</think> sections that reasoning models put in their output. */
export function stripThinking(text: string) {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

class ThinkFilter {
  private inside = false;
  private pending = "";
  push(text: string): string {
    this.pending += text;
    let out = "";
    for (;;) {
      if (this.inside) {
        const end = this.pending.indexOf("</think>");
        if (end < 0) {
          this.pending = this.pending.slice(-8);
          return out;
        }
        this.pending = this.pending.slice(end + 8);
        this.inside = false;
      } else {
        const start = this.pending.indexOf("<think>");
        if (start < 0) {
          // Hold back a possible partial "<think" tag.
          const keep = this.pending.lastIndexOf("<");
          if (keep >= 0 && this.pending.length - keep < 7) {
            out += this.pending.slice(0, keep);
            this.pending = this.pending.slice(keep);
          } else {
            out += this.pending;
            this.pending = "";
          }
          return out;
        }
        out += this.pending.slice(0, start);
        this.pending = this.pending.slice(start + 7);
        this.inside = true;
      }
    }
  }
}

export type { ChatTurn };
