import type { CslItem } from "../../shared/csl";
import type { DocContext } from "../../shared/schemas";
import type { CitationResult, PaperSearch, Resolved, ZoteroItem } from "../../shared/scholarship";

async function call<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api/scholarship/${path}`, body === undefined ? { signal } : { method: "POST", signal, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `${res.status} ${res.statusText}`);
  return data as T;
}

export const scholarApi = {
  resolve: (text: string, signal?: AbortSignal) => call<Resolved[]>("resolve", { text }, signal),
  search: (query: string, signal?: AbortSignal) => call<PaperSearch>("search", { query }, signal),
  zotero: (q: string, signal?: AbortSignal) => call<ZoteroItem[]>(`zotero?q=${encodeURIComponent(q)}`, undefined, signal),
  check: (b: { context: DocContext; docId: string; statement: string; paragraph: string; reference: CslItem; others: number }, signal?: AbortSignal) => call<CitationResult>("check", b, signal),
};
