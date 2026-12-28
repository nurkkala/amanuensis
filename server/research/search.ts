// Web search and page reading for backends that can't browse on their own
// (Ollama, oMLX and other OpenAI-compatible servers).
// Uses official search APIs only; pages are read when a model cites or researches them.
import type { Settings } from "../../shared/schemas.js";

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

const UA = "Amanuensis/0.1 (local writing assistant)";

export async function webSearch(settings: Settings["search"], query: string, limit = 6, signal?: AbortSignal): Promise<SearchHit[]> {
  switch (settings.provider) {
    case "none":
      return [];
    case "searxng":
      return searxng(settings.baseUrl || "http://localhost:8080", query, limit, signal);
    case "brave":
      return brave(settings.apiKey, query, limit, signal);
    case "tavily":
      return tavily(settings.apiKey, query, limit, signal);
    case "wikipedia":
    default:
      return wikipedia(query, limit, signal);
  }
}

async function searxng(base: string, query: string, limit: number, signal?: AbortSignal): Promise<SearchHit[]> {
  const url = `${base.replace(/\/+$/, "")}/search?format=json&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { signal, headers: { "user-agent": UA } });
  if (!res.ok) throw new Error(`SearXNG returned ${res.status} (is the JSON format enabled in settings.yml?)`);
  const body = (await res.json()) as { results?: { title: string; url: string; content?: string }[] };
  return (body.results ?? []).slice(0, limit).map((r) => ({ title: r.title, url: r.url, snippet: r.content ?? "" }));
}

async function brave(key: string, query: string, limit: number, signal?: AbortSignal): Promise<SearchHit[]> {
  if (!key) throw new Error("Brave Search needs an API key (Settings → Web research).");
  const res = await fetch(`https://api.search.brave.com/res/v1/web/search?count=${limit}&q=${encodeURIComponent(query)}`, {
    signal,
    headers: { accept: "application/json", "x-subscription-token": key },
  });
  if (!res.ok) throw new Error(`Brave Search returned ${res.status}`);
  const body = (await res.json()) as { web?: { results?: { title: string; url: string; description?: string }[] } };
  return (body.web?.results ?? []).map((r) => ({ title: r.title, url: r.url, snippet: stripTags(r.description ?? "") }));
}

async function tavily(key: string, query: string, limit: number, signal?: AbortSignal): Promise<SearchHit[]> {
  if (!key) throw new Error("Tavily needs an API key (Settings → Web research).");
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, max_results: limit }),
  });
  if (!res.ok) throw new Error(`Tavily returned ${res.status}`);
  const body = (await res.json()) as { results?: { title: string; url: string; content?: string }[] };
  return (body.results ?? []).map((r) => ({ title: r.title, url: r.url, snippet: r.content ?? "" }));
}

/** Wikipedia's search API: no key needed, and a good first stop for technical and scientific claims. */
async function wikipedia(query: string, limit: number, signal?: AbortSignal): Promise<SearchHit[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&utf8=1&srlimit=${limit}&srsearch=${encodeURIComponent(query)}`;
  const res = await fetch(url, { signal, headers: { "user-agent": UA, "api-user-agent": "Amanuensis/0.1 (local writing assistant)" } });
  if (!res.ok) throw new Error(`Wikipedia returned ${res.status}`);
  const body = (await res.json()) as { query?: { search?: { title: string; snippet: string }[] } };
  return (body.query?.search ?? []).map((r) => ({
    title: `${r.title} (Wikipedia)`,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, "_"))}`,
    snippet: decodeEntities(stripTags(r.snippet)),
  }));
}

/** Fetch a page and reduce it to readable text. */
export async function readPage(url: string, maxChars = 6000, signal?: AbortSignal): Promise<string> {
  if (!/^https?:\/\//i.test(url)) throw new Error("Only http(s) pages can be read.");
  const host = new URL(url).hostname;
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[::1\])/.test(host)) throw new Error("Refusing to read a local-network address.");
  const res = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
    headers: { "user-agent": UA, accept: "text/html,text/plain;q=0.9,*/*;q=0.5" },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`${res.status}`);
  const type = res.headers.get("content-type") ?? "";
  if (!/text|html|xml|json/.test(type)) throw new Error(`Unsupported content type ${type}`);
  const raw = await res.text();
  const text = /html/.test(type) ? htmlToText(raw) : raw;
  return text.slice(0, maxChars);
}

export function htmlToText(html: string): string {
  let body = html;
  const main = body.match(/<(article|main)[\s\S]*?<\/\1>/i);
  if (main && main[0].length > 1500) body = main[0];
  body = body
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|aside)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article)>/gi, "\n");
  return decodeEntities(stripTags(body))
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n\s*\n\s*/g, "\n\n")
    .trim();
}

function stripTags(s: string) {
  return s.replace(/<[^>]+>/g, "");
}

function decodeEntities(s: string) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}
