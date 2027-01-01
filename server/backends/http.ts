import { assertFits } from "./context.js";
import type { BackendConfig, StreamEvent } from "../../shared/schemas.js";
import { extractJson, strictJsonSchema, validate } from "../json.js";
import { currentTrace } from "../trace.js";
import type { Backend, ChatTurn, JsonRequest, JsonResult, StreamRequest } from "./types.js";

/** fetch() that records the request and (for non-streamed bodies) the response behind the scenes. */
async function tracedFetch(url: string, init: RequestInit & { body: string }, streamed = false): Promise<Response> {
  const t = currentTrace();
  t?.set({ command: `${init.method ?? "GET"} ${url}`, stdin: prettyJson(init.body) });
  const res = await fetch(url, {...init, redirect:"error"});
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

/** For a stream that ends without its provider's own end marker: what came is only part of the answer. */
export const cutOff = (who: string) => new Error(`${who} stopped before the answer was finished. Try again.`);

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

interface ModelInfo {
  capabilities?: string[];
  model_info?: Record<string, unknown>;
  details?: { format?: string; runner?: string };
}

export class OllamaBackend implements Backend {
  nativeWeb = false;
  private shown: Promise<{ info: ModelInfo | null }> | null = null;
  constructor(public config: BackendConfig) {}

  private get base() {
    return trimSlash(this.config.baseUrl || "http://localhost:11434");
  }

  /** What /api/show says about the model, looked up once. */
  private show(): Promise<{ info: ModelInfo | null }> {
    this.shown ??= fetch(`${this.base}/api/show`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: this.config.model }),
      signal: AbortSignal.timeout(5000),
    })
      .then(async (r) => ({ info: r.ok ? ((await r.json()) as ModelInfo) : null }))
      .catch(() => {
        this.shown = null; // try again next time
        return { info: null };
      });
    return this.shown;
  }

  private async caps(): Promise<string[]> {
    return (await this.show()).info?.capabilities ?? [];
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

  /**
   * How much the model will really read. Ollama's MLX engine ignores num_ctx and goes by the
   * model's own limit; its llama.cpp engine keeps to num_ctx and drops what doesn't fit.
   */
  private async room(): Promise<number> {
    const { info } = await this.show();
    const own = Number(Object.entries(info?.model_info ?? {}).find(([k]) => k.endsWith(".context_length"))?.[1]) || 0;
    if (info?.details?.runner === "mlx" || info?.details?.format === "safetensors") return own || OLLAMA_NUM_CTX;
    return own ? Math.min(own, OLLAMA_NUM_CTX) : OLLAMA_NUM_CTX;
  }

  private async fits(parts: string[]) {
    assertFits(parts, await this.room(), this.config.model, "Work on a shorter part of the document, or choose Claude or Codex for this job in Settings. If your computer has the memory, you can give Ollama more room: start Amanuensis with AMANUENSIS_OLLAMA_CTX set to a larger number.");
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    const room = await this.room();
    await this.fits([req.system, jsonInstruction(req)]);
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
    let finished = false;
    const t = currentTrace();
    for await (const line of lines(res.body)) {
      const chunk = JSON.parse(line) as { message?: { content?: string; thinking?: string }; error?: string; done?: boolean; prompt_eval_count?: number; eval_count?: number };
      if (chunk.error) throw new Error(`Ollama: ${chunk.error}`);
      if (chunk.message?.thinking) t?.raw(chunk.message.thinking);
      if (chunk.message?.content) {
        content += chunk.message.content;
        t?.output(chunk.message.content);
      }
      if (chunk.done) finished = true;
      if (chunk.done && chunk.prompt_eval_count !== undefined) {
        t?.set({ usage: { input: chunk.prompt_eval_count, output: chunk.eval_count ?? 0, cached: 0 } });
        if (chunk.prompt_eval_count >= room - 64) t?.note(`The prompt filled the ${room}-token context window, so Ollama may have dropped its beginning.`);
      }
    }
    if (!finished) throw cutOff("Ollama");
    return { data: validate(req.schema, extractJson(content)), sources: [], model: this.config.model };
  }

  async *streamText(req: StreamRequest): AsyncIterable<StreamEvent> {
    await this.fits([req.system, ...req.messages.map((m) => m.content)]);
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
    let finished = false;
    for await (const line of lines(res.body)) {
      currentTrace()?.raw(line + "\n");
      const chunk = JSON.parse(line) as { message?: { content?: string; thinking?: string }; error?: string; done?: boolean; prompt_eval_count?: number; eval_count?: number };
      if (chunk.error) throw new Error(`Ollama: ${chunk.error}`);
      if (chunk.message?.thinking && !thinking) {
        thinking = true;
        yield { type: "status", text: "Thinking…" };
      }
      if (chunk.message?.content) yield { type: "text", text: chunk.message.content };
      if (chunk.done) finished = true;
      if (chunk.done && chunk.eval_count !== undefined) currentTrace()?.set({ usage: { input: chunk.prompt_eval_count ?? 0, output: chunk.eval_count, cached: 0 } });
    }
    if (!finished) throw cutOff("Ollama");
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

interface OpenAIUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
}
function recordOpenAIUsage(u: OpenAIUsage | null | undefined) {
  if (u && typeof u.prompt_tokens === "number") currentTrace()?.set({ usage: { input: u.prompt_tokens, output: u.completion_tokens ?? 0, cached: u.prompt_tokens_details?.cached_tokens ?? 0 } });
}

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

  /** How much the model can take, where the server says: vLLM and oMLX with the model, llama.cpp at /props. */
  private room: Promise<number | null> | null = null;
  private contextSize(): Promise<number | null> {
    const get = (url: string) => fetch(url, { headers: this.headers(), signal: AbortSignal.timeout(3000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    this.room ??= (async () => {
      const list = (await get(`${this.base}/models`)) as { data?: { id: string; max_model_len?: number }[] } | null;
      const mine = list?.data?.find((m) => m.id === this.config.model) ?? (list?.data?.length === 1 ? list.data[0] : undefined);
      const props = mine?.max_model_len ? null : ((await get(`${this.base.replace(/\/v1$/, "")}/props`)) as { default_generation_settings?: { n_ctx?: number } } | null);
      const size = Number(mine?.max_model_len ?? props?.default_generation_settings?.n_ctx ?? 0);
      if (!list) this.room = null; // not running yet: look again next time
      return size > 0 ? size : null;
    })();
    return this.room;
  }

  private async fits(parts: string[]) {
    assertFits(parts, await this.contextSize(), this.config.model, "Work on a shorter part of the document, choose Claude or Codex for this job in Settings, or start the server with a larger context.");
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
    await this.fits(messages.map((m) => m.content));
    const format = { type: "json_schema", json_schema: { name: req.name, strict: true, schema: strictJsonSchema(req.schema) } };
    let res = await this.complete(messages, req.signal, format);
    // Not every local server implements json_schema; fall back to prompt-only JSON.
    if (res.status === 400 || res.status === 422) {
      currentTrace()?.note("The server rejected json_schema output; retrying with prompt-only JSON.");
      res = await this.complete(messages, req.signal);
    }
    if (!res.ok) throw await failure(res, this.config.label);
    const body = (await res.json()) as { model?: string; usage?: OpenAIUsage; choices?: { message?: { content?: string } }[] };
    recordOpenAIUsage(body.usage);
    const text = body.choices?.[0]?.message?.content ?? "";
    return { data: validate(req.schema, extractJson(stripThinking(text))), sources: [], model: body.model || this.config.model || undefined };
  }

  async *streamText(req: StreamRequest): AsyncIterable<StreamEvent> {
    await this.fits([req.system, ...req.messages.map((m) => m.content)]);
    const start = (extra: object) =>
      tracedFetch(`${this.base}/chat/completions`, {
        method: "POST",
        headers: this.headers(),
        signal: req.signal,
        body: JSON.stringify({
          model: this.config.model,
          stream: true,
          ...extra,
          messages: [{ role: "system", content: req.system }, ...req.messages],
        }),
      }, true);
    let res = await start({ stream_options: { include_usage: true } });
    // Not every local server can count tokens while streaming.
    if (res.status === 400 || res.status === 422) res = await start({});
    if (!res.ok || !res.body) throw await failure(res, this.config.label);
    const think = new ThinkFilter();
    let finished = false; // [DONE], or a reason for finishing from servers that don't send it
    for await (const line of lines(res.body)) {
      currentTrace()?.raw(line + "\n");
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") {
        finished = true;
        break;
      }
      const chunk = JSON.parse(data) as { usage?: OpenAIUsage | null; choices?: { delta?: { content?: string }; finish_reason?: string | null }[] };
      if (chunk.choices?.[0]?.finish_reason) finished = true;
      recordOpenAIUsage(chunk.usage);
      const text = think.push(chunk.choices?.[0]?.delta?.content ?? "");
      if (text) yield { type: "text", text };
    }
    const rest = think.end();
    if (rest) yield { type: "text", text: rest };
    if (!finished) throw cutOff(this.config.label);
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
  /** What was held back in case it began a tag, now that nothing can follow it. */
  end(): string {
    return this.inside ? "" : this.pending;
  }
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
