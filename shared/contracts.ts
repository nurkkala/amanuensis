import { investigationRequest, investigationReply } from "./investigation.js";
import { ElsewhereSchema, NoteReplySchema, PartsSchema } from "./rewrite.js";
import { generation, planSchema, claimSchema } from "./production.js";
import { OutlineSchema, OutlineGapsSchema, RestructureSchema } from "./schemas.js";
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
const turn = z.object({ role: z.enum(["user", "assistant"]), content: text });
const backend = text.optional();
const section = z.object({ title: text, intent: text, level: z.number(), kind: text.optional() }).loose();
export const contracts = new Map<string, [z.ZodType, z.ZodType]>([
  ["/api/investigate", [investigationRequest, investigationReply]],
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
  [
    "/api/docreview",
    [
      manuscript.extend({
        focus: text.max(6000).optional(),
        backend: text.optional(),
        reviewer: z.enum(Object.keys(reviewers)).optional(),
      }),
      DocReviewSchema.loose(),
    ],
  ],
  ["/api/alignment", [manuscript, AlignmentSchema.loose()]],
  ["/api/docs", [z.object({ title: text, mode: text, purpose: text, level: text }).partial(), z.object({ id: text })]],
  ["/api/compose", [generation.extend({ context }), z.union([planSchema, claimSchema, z.object({ markdown: text })])]],
  [
    "/api/note/reply",
    [
      z.object({ context, passage: text, quote: text, replacement: text, explanation: text, thread: z.array(turn) }),
      NoteReplySchema.loose(),
    ],
  ],
  [
    "/api/rewrite/parts",
    [
      z.object({ context, backend, instruction: text, parts: z.array(z.object({ section: text, text })).min(1) }),
      PartsSchema.loose(),
    ],
  ],
  [
    "/api/rewrite/elsewhere",
    [z.object({ context, backend, document: text, before: text, after: text }), ElsewhereSchema.loose()],
  ],
  [
    "/api/chat",
    [
      z.strictObject({
        context,
        backend,
        markdown: text,
        messages: z.array(turn).min(1),
        web: z.boolean().optional(),
        desk: z.boolean().optional(),
        librarySource: text.optional(),
      }),
      z.unknown(),
    ],
  ],
  [
    "/api/transform",
    [
      z.object({
        context,
        backend,
        instruction: text,
        selection: text,
        before: text.optional(),
        after: text.optional(),
        placement: z.enum(["insert", "replace"]).optional(),
        library: z.boolean().optional(),
        previous: z.object({ text, asks: z.array(text) }).optional(),
      }),
      z.unknown(),
    ],
  ],
  [
    "/api/outline",
    [
      manuscript.extend({
        action: z.enum(["propose", "expand", "missing", "restructure", "revise"]),
        target: text.optional(),
        description: text.optional(),
        proposal: text.optional(),
        instruction: text.optional(),
      }),
      z.union([
        OutlineSchema.extend({ sections: z.array(section) }).loose(),
        OutlineGapsSchema.extend({ additions: z.array(section) }).loose(),
        RestructureSchema.loose(),
      ]),
    ],
  ],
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
