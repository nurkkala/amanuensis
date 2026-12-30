// Whole-document checks, the style guide, and what's been learned from the author's choices.
import { memory } from "./production.js";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { stylePrompt, type AiCheckEvent } from "../../shared/checks.js";
import { offer, record, type Outcome } from "../../shared/learning.js";
import { SuggestionSchema, type StreamEvent } from "../../shared/schemas.js";
import { checkDocument, learnStyle } from "../checks/run.js";
import { abortOnClose, ctxOf, fail, json, sse } from "../http-helpers.js";
import { backendFor } from "../settings.js";
import { guideFor, readAppStyle, readDocStyle, readLearning, writeAppStyle, writeDocStyle, writeLearning } from "../style.js";
import { withActivity } from "../trace.js";

/**
 * Puts the author's style guide into the document context of every AI request, choosing
 * the entries that matter for the passage at hand. `persona` prints it.
 */
export function styleContext(req: Request, _res: Response, next: NextFunction) {
  const b = req.body as { context?: Record<string, unknown>; passage?: unknown; claim?: unknown; selection?: unknown; before?: unknown; markdown?: unknown } | undefined;
  if (req.method === "POST" && b?.context && typeof b.context === "object") {
    delete b.context.style;
    try {
      const focus = [b.passage, b.claim, b.selection, b.markdown].find((x): x is string => typeof x === "string" && !!x.trim()) ?? (typeof b.before === "string" ? b.before : "");
      const style = stylePrompt(guideFor(b.context.docId), focus);
      if (style) b.context.style = style;
      const rules=memory(b.context.docId);
      if(rules)b.context.style=[style,"Editorial memory. More specific scopes take precedence.",rules].filter(Boolean).join("\n");
    } catch (err) {
      console.error("[amanuensis] style guide:", (err as Error).message);
    }
  }
  next();
}

export const checksRouter = Router();

const Sections = z.array(z.object({ title: z.string(), text: z.string() })).max(5000);

checksRouter.post("/api/checks/ai", (req, res) => {
  const signal = abortOnClose(res);
  const sections = Sections.safeParse(req.body?.sections);
  if (!sections.success) return void res.status(400).json({ error: "Invalid document" });
  const { mode } = ctxOf(req);
  void withActivity("Document check", () => sse(res, events((onStatus) => checkDocument(backendFor("writer"), sections.data, mode, onStatus, signal)) as AsyncIterable<unknown> as AsyncIterable<StreamEvent>));
});

/** Status messages as they come, then the result. */
async function* events(run: (onStatus: (s: string) => void) => Promise<Extract<AiCheckEvent, { type: "result" }>["result"]>): AsyncIterable<AiCheckEvent> {
  const queue: string[] = [];
  let wake = () => {};
  let settled = false;
  const work = run((s) => {
    queue.push(s);
    wake();
  }).finally(() => {
    settled = true;
    wake();
  });
  work.catch(() => {}); // reported by the await below
  while (!settled || queue.length) {
    if (queue.length) yield { type: "status", text: queue.shift()! };
    else await new Promise<void>((r) => {
      wake = r;
      if (settled || queue.length) r();
    });
  }
  yield { type: "result", result: await work };
}

checksRouter.post("/api/style/learn", json(async (req, _res, signal) => learnStyle(backendFor("writer"), Sections.parse(req.body?.sections), signal), "Learn a style"));

const sync = (fn: (req: Request) => unknown) => (req: Request, res: Response) => {
  try {
    res.json(fn(req));
  } catch (err) {
    if (err instanceof z.ZodError) res.status(400).json({ error: `That style guide isn't valid: ${err.issues[0]?.path.join(".")} ${err.issues[0]?.message}` });
    else if ((err as Error).message === "Invalid document id") res.status(400).json({ error: "Invalid document id" });
    else fail(res, err);
  }
};

checksRouter.get("/api/style", sync(() => readAppStyle()));
checksRouter.put("/api/style", sync((req) => writeAppStyle(req.body)));
checksRouter.get("/api/style/:id", sync((req) => readDocStyle(String(req.params.id))));
checksRouter.put("/api/style/:id", sync((req) => writeDocStyle(String(req.params.id), req.body)));

checksRouter.get("/api/learning", sync(() => readLearning()));
checksRouter.delete("/api/learning", sync((req) => writeLearning({ habits: req.query.key ? readLearning().habits.filter((h) => h.key !== req.query.key) : [] })));
checksRouter.post("/api/learning/decline", sync((req) => writeLearning({ habits: readLearning().habits.map((h) => (h.key === req.body?.key ? { ...h, declined: true } : h)) })));
/** Count one accepted or dismissed suggestion, and say whether a rule is worth proposing. */
checksRouter.post("/api/learning", sync((req) => {
  const outcome: Outcome = req.body?.outcome === "accepted" ? "accepted" : "dismissed";
  const state = writeLearning(record(readLearning(), SuggestionSchema.parse(req.body?.suggestion), outcome));
  const guide = guideFor(req.body?.docId);
  return { offer: offer(state, guide.rules.map((r) => r.quiet).filter(Boolean), guide.terms) };
}));
