import type { NextFunction, Request, Response } from "express";
import type { DocContext, StreamEvent } from "../shared/schemas.js";
import { describeError } from "./errors.js";
import { currentActivity, withActivity } from "./trace.js";

/** Abort the model call when the browser goes away (e.g. the author kept typing). */
export function abortOnClose(res: Response) {
  const ctl = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) ctl.abort();
  });
  return ctl.signal;
}

export function fail(res: Response, err: unknown) {
  if ((err as Error)?.name === "AbortError" || res.destroyed) return;
  const message = describeError(err);
  console.error("[amanuensis]", message);
  if (!res.headersSent) res.status(500).json({ error: message });
}

/** The last stop for what no route handled, such as a body that isn't JSON. Express's own page shows a stack trace with local paths. */
export function errorPage(err: unknown, _req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(err);
  const { status, type } = (err ?? {}) as { status?: unknown; type?: unknown };
  const refused = typeof status === "number" && status >= 400 && status < 500;
  if (!refused) console.error("[amanuensis]", err);
  const error = type === "entity.parse.failed" ? "The request isn't valid JSON." : type === "entity.too.large" ? "That's too large to send." : refused ? "The request can't be read." : "Something went wrong in the Amanuensis server. Its terminal window has the details.";
  res.status(refused ? status : 500).json({ error });
}

export const json =
  (fn: (req: Request, res: Response, signal: AbortSignal) => Promise<unknown>, activity?: string) =>
  async (req: Request, res: Response) => {
    const signal = abortOnClose(res);
    const work = async () => {
      const result = await fn(req, res, signal);
      // Say which AI produced it, so the card can show it.
      const author = currentActivity()?.author;
      return author && result && typeof result === "object" && !Array.isArray(result) ? { ...result, author } : result;
    };
    try {
      res.json(await (activity ? withActivity(activity, work) : work()));
    } catch (err) {
      fail(res, err);
    }
  };

export async function sse(res: Response, events: AsyncIterable<StreamEvent>) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  const send = (e: StreamEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  try {
    for await (const e of events) {
      if (res.destroyed) return;
      send(e);
    }
    const author = currentActivity()?.author;
    if (author) send({ type: "author", author });
    send({ type: "done" });
  } catch (err) {
    if ((err as Error)?.name !== "AbortError") send({ type: "error", message: describeError(err) });
  } finally {
    res.end();
  }
}

export const ctxOf = (req: Request): DocContext => ({
  title: "",
  mode: "general",
  purpose: "",
  audience: "",
  styleNotes: "",
  outline: [],
  ...(req.body?.context ?? {}),
});
