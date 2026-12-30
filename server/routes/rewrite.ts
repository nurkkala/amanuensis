// Following a rewrite through the document, and discussing a margin note.
import { Router } from "express";
import { ElsewhereSchema, mendLatex, NoteReplySchema, PartsSchema, type NoteTurn } from "../../shared/rewrite.js";
import { ctxOf, json } from "../http-helpers.js";
import { persona } from "../prompts.js";
import { elsewherePrompt, noteReplyPrompt, partsPrompt } from "../prompts/rewrite.js";
import { backendFor } from "../settings.js";

export const rewriteRoutes = Router();
const words = (v: unknown, max: number) => (typeof v === "string" ? v : "").slice(0, max);

rewriteRoutes.post(
  "/rewrite/elsewhere",
  json(async (req, _res, signal) => {
    const b = req.body ?? {};
    const { data } = await backendFor("writer", b.backend).generateJson({
      system: persona({ ...ctxOf(req), outline: [] }),
      prompt: elsewherePrompt(words(b.document, 400_000), words(b.before, 40_000), words(b.after, 40_000)),
      schema: ElsewhereSchema,
      name: "rewrite_elsewhere",
      web: false,
      effort: "medium",
      signal,
    });
    return data;
  }, "Matching changes"),
);

rewriteRoutes.post(
  "/rewrite/parts",
  json(async (req, _res, signal) => {
    const b = req.body ?? {};
    const parts = (Array.isArray(b.parts) ? b.parts : []).map((p: { section?: unknown; text?: unknown }) => ({ section: words(p?.section, 300), text: words(p?.text, 40_000) }));
    if (!parts.length || !words(b.instruction, 8000).trim()) throw new Error("There's nothing to rewrite.");
    const { data } = await backendFor("writer", b.backend).generateJson({
      system: persona(ctxOf(req)),
      prompt: partsPrompt(words(b.instruction, 8000), parts),
      schema: PartsSchema,
      name: "rewrite_parts",
      web: false,
      effort: "medium",
      signal,
    });
    return { parts: data.parts.map((p) => ({ ...p, text: mendLatex(p.text) })) };
  }, "Rewrite of several paragraphs"),
);

rewriteRoutes.post(
  "/note/reply",
  json(async (req, _res, signal) => {
    const b = req.body ?? {};
    const thread = (Array.isArray(b.thread) ? b.thread : []).slice(-20).map((t: NoteTurn) => ({ role: t.role === "assistant" ? ("assistant" as const) : ("user" as const), content: words(t.content, 4000) }));
    if (!thread.length) throw new Error("There's nothing to reply to.");
    const { data } = await backendFor("writer").generateJson({
      system: persona(ctxOf(req)),
      prompt: noteReplyPrompt(words(b.passage, 8000), words(b.quote, 2000), words(b.replacement, 4000), words(b.explanation, 2000), thread),
      schema: NoteReplySchema,
      name: "note_reply",
      web: false,
      effort: "medium",
      signal,
    });
    return data;
  }, "Margin note reply"),
);
