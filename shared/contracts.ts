import { z } from "zod";
import { AlignmentSchema, DocReviewSchema, FactCheckSchema, ResearchSchema, ReviewSchema, WRITING_MODES } from "./schemas.js";
import { actionSchema, deskSchema, reviewers } from "./workshop.js";
const text = z.string();
const context = z
  .object({
    title: text,
    mode: z.enum(WRITING_MODES),
    purpose: text,
    audience: text,
    styleNotes: text,
    level: text,
    outline: z.array(text),
    docId: text.regex(/^[\w-]{1,120}$/),
    style: text,
  })
  .partial()
  .optional();
const manuscript = z.object({ context, markdown: text });
const doc = z.object({ id: text, title: text, mode: text, updated: z.number(), words: z.number() });
export const contracts = new Map<string, [z.ZodType, z.ZodType]>([
  [
    "/api/review",
    [
      z.object({
        context,
        passage: text,
        before: text.optional(),
        dismissed: z.array(text).optional(),
        accepted: z.array(z.object({ was: text, now: text })).optional(),
        changed: z.array(text).optional(),
      }),
      ReviewSchema.loose(),
    ],
  ],
  ["/api/factcheck", [z.object({ context, claim: text, sentence: text.optional() }), FactCheckSchema.loose()]],
  ["/api/research", [z.object({ context, passage: text, question: text }), ResearchSchema.loose()]],
  ["/api/docreview", [manuscript.extend({ focus:text.max(6000).optional(), backend: text.optional(), reviewer: z.enum(Object.keys(reviewers)).optional() }), DocReviewSchema.loose()]],
  ["/api/alignment", [manuscript, AlignmentSchema.loose()]],
  ["/api/docs", [z.object({ title: text, mode: text, purpose: text, level: text }).partial(), z.object({ id: text })]],
  ["/api/workshop", [actionSchema, deskSchema]],
]);
export function contract(method: string, url: string) {
  if (method === "GET" && url === "/api/docs") return [z.undefined(), z.array(doc)] as const;
  const route = safetyContract(method, url);
  if (route) return route;
  if (method !== "POST") return;
  return contracts.get(url.startsWith("/api/workshop/") ? "/api/workshop" : url);
}

import { VERSION_KINDS } from "./safety.js";
const empty = z.undefined(),
  id = z.object({ id: text }),
  markdown = z.object({ markdown: text });
const rev = z.object({ rev: text });
const ticket = z.object({ base: text.nullable().optional(), session: text.optional(), seq: z.int().nonnegative().optional() });
const saved = rev.extend({ ok: z.literal(true), savedAt: z.number() });
const kind = z.enum(VERSION_KINDS);
const state = z.record(text, z.unknown());
const safety = new Map<string, [z.ZodType, z.ZodType]>([
  ["GET /docs/:id", [empty, markdown.extend({ rev: text, writers: z.record(text, z.number()) })]],
  ["PUT /docs/:id", [ticket.extend({ markdown: text, keep: kind.optional() }), saved]],
  ["DELETE /docs/:id", [empty, z.object({ ok: z.literal(true) })]],
  ["GET /docs/:id/rev", [empty, rev]],
  ["GET /docs/:id/history", [empty, z.array(id.extend({ kind, at: z.number(), name: text, words: z.number() }))]],
  ["GET /docs/:id/history/:version", [empty, markdown]],
  ["POST /docs/:id/history", [z.object({ kind, name: text.optional(), markdown: text.optional() }), id]],
  ["POST /docs/:id/history/:version/restore", [ticket, saved.extend({ markdown: text })]],
  ["GET /docs/:id/state", [empty, rev.extend({ state })]],
  [
    "PUT /docs/:id/state",
    [
      z.object({ base: text, session: text, state }),
      z.union([rev.extend({ conflict: z.literal(false) }), z.object({ conflict: z.literal(true), copy: text })]),
    ],
  ],
  ["GET /trash", [empty, z.array(id.extend({ docId: text, title: text, words: z.number(), deletedAt: z.number() }))]],
  ["POST /trash/:id/restore", [z.object({}).optional(), id]],
]);
function safetyContract(method: string, url: string) {
  const route = url
    .replace(/^\/api\/(docs|trash)\/[^/]+/, "/$1/:id")
    .replace(/\/history\/[^/]+/, "/history/:version")
    .replace(/^\/api\/trash$/, "/trash");
  return safety.get(method + " " + route);
}
