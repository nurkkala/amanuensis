import { trackQuery, type InvestigationContext } from "./queryFlow";
import type { Packet, Interpretation } from "../../shared/investigation";
import {guardedRequest} from "./privacy";
import type { ElsewhereEdit, RewrittenPart, NoteReply, NoteTurn } from "../../shared/rewrite";
import type {
  BackendConfig,
  BackendStatus,
  DocContext,
  Alignment,
  Author,
  OutlineAction,
  DocReview,
  FactCheck,
  Research,
  Review,
  Settings,
  StreamEvent, Settled } from "../../shared/schemas";

export interface DocInfo {
  id: string;
  title: string;
  mode: string;
  updated: number;
  words: number;
}

import {documentSignal} from "./session";
import {contract} from "../../shared/contracts";
export async function call<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  if(body&&typeof body==="object"&&"context" in body)signal=documentSignal(signal);
  return trackQuery(method === "POST" ? url : "", body, signal, headers => request<T>(method, url, body, signal, headers));
}

export function askAboutFindings(packet: Packet, signal: AbortSignal, context: InvestigationContext) {
  const url = "/api/investigate";
  return trackQuery(url, packet, signal, headers => request<Interpretation>("POST", url, packet, signal, headers), context);
}

async function request<T>(method: string, url: string, body: unknown, signal: AbortSignal | undefined, headers: Record<string, string>): Promise<T> {
  const raw=body instanceof Blob;
  const res = await guardedRequest(url, {
    method,
    signal,
    headers: body === undefined ? undefined : { ...headers, "content-type": raw?"application/octet-stream":"application/json" },
    body: body === undefined ? undefined : raw?body:JSON.stringify(body),
  });
  const data = await res.json().catch(() => {signal?.throwIfAborted();throw Error("Unreadable response from "+url+" ("+res.status+")")});
  signal?.throwIfAborted();
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `${res.status} ${res.statusText}`);
  const schema=contract(method,url);
  return (schema?schema[1].parse(data):data) as T;
}

export const api = {
  settings: () => call<Settings>("GET", "/api/settings"),
  saveSettings: (s: Settings) => call<Settings>("PUT", "/api/settings", s),
  status: () => call<BackendStatus[]>("GET", "/api/backends/status"),
  testBackend: (b: BackendConfig) => call<BackendStatus>("POST", "/api/backends/test", b),

  docs: () => call<DocInfo[]>("GET", "/api/docs"),
  doc: (id: string) => call<{ markdown: string }>("GET", `/api/docs/${id}`),
  createDoc: (title: string, mode: string, purpose = "", level?: string) => call<{ id: string }>("POST", "/api/docs", { title, mode, purpose, level }),
  deleteDoc: (id: string) => call<{ ok: boolean }>("DELETE", `/api/docs/${id}`),

  review: (context: DocContext, passage: string, before: string, settled: Settled, signal?: AbortSignal) =>
    call<Review & { author?: Author }>("POST", "/api/review", { context, passage, before, ...settled }, signal),
  factCheck: (context: DocContext, claim: string, sentence: string, signal?: AbortSignal) =>
    call<FactCheck & { author?: Author }>("POST", "/api/factcheck", { context, claim, sentence }, signal),
  research: (context: DocContext, passage: string, question: string, signal?: AbortSignal) =>
    call<Research>("POST", "/api/research", { context, passage, question }, signal),
  docReview: (context: DocContext, markdown: string, signal?: AbortSignal) =>
    call<DocReview>("POST", "/api/docreview", { context, markdown }, signal),
  rewriteParts: (context: DocContext, instruction: string, parts: { section: string; text: string }[], signal?: AbortSignal, backend?: string) =>
    call<{ parts: RewrittenPart[] }>("POST", "/api/rewrite/parts", { context, instruction, parts, backend }, signal),
  elsewhere: (context: DocContext, document: string, before: string, after: string, signal?: AbortSignal, backend?: string) => call<{ edits: ElsewhereEdit[] }>("POST", "/api/rewrite/elsewhere", { context, document, before, after, backend }, signal),
  noteReply: (b: { context: DocContext; passage: string; quote: string; replacement: string; explanation: string; thread: NoteTurn[] }) => call<NoteReply>("POST", "/api/note/reply", b),
  outline: <T,>(context: DocContext, action: OutlineAction, markdown: string, description: string, target: string, signal?: AbortSignal, extra: { proposal?: string; instruction?: string } = {}) =>
    call<T>("POST", "/api/outline", { context, action, markdown, description, target, ...extra }, signal),
  alignment: (context: DocContext, markdown: string, signal?: AbortSignal) =>
    call<Alignment>("POST", "/api/alignment", { context, markdown }, signal),
};

/** POST and read a server-sent event stream of StreamEvents. */
export async function stream(url: string, body: unknown, onEvent: (e: StreamEvent) => void, signal?: AbortSignal) {
  if(body&&typeof body==="object"&&"context" in body)signal=documentSignal(signal);
  return trackQuery(url, body, signal, headers => readStream(url, body, onEvent, signal, headers));
}

async function readStream(url: string, body: unknown, onEvent: (e: StreamEvent) => void, signal: AbortSignal | undefined, headers: Record<string, string>) {
  const res = await guardedRequest(url, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    signal?.throwIfAborted();
    if (done) throw new Error("The response ended before completion. Please try again.");
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) >= 0) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data:"));
      if (!line) continue;
      const event = JSON.parse(line.slice(5)) as StreamEvent;
      if (event.type === "error") throw new Error(event.message);
      onEvent(event);
      if (event.type === "done") return;
    }
  }
}
