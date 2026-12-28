import express, { type Request, type Response } from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import type { DocContext, Role, Settings, StreamEvent } from "../shared/schemas.js";
import { describeError } from "./errors.js";
import type { ChatTurn } from "./backends/types.js";
import { createDoc, listDocs, readDoc, trashDoc, writeDoc } from "./docs.js";
import { backendById, backendFor, createBackend, getSettings, publicSettings, saveSettings } from "./settings.js";
import * as tasks from "./tasks.js";
import { clearTraces, recentTraces, traceEvents, withActivity } from "./trace.js";

const app = express();
app.use(express.json({ limit: "20mb" }));

const PORT = Number(process.env.PORT ?? 8787);

/** Abort the model call when the browser goes away (e.g. the author kept typing). */
function abortOnClose(res: Response) {
  const ctl = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) ctl.abort();
  });
  return ctl.signal;
}

function fail(res: Response, err: unknown) {
  if ((err as Error)?.name === "AbortError" || res.destroyed) return;
  const message = describeError(err);
  console.error("[amanuensis]", message);
  if (!res.headersSent) res.status(500).json({ error: message });
}

const json =
  (fn: (req: Request, res: Response, signal: AbortSignal) => Promise<unknown>, activity?: string) =>
  async (req: Request, res: Response) => {
    const signal = abortOnClose(res);
    const work = () => fn(req, res, signal);
    try {
      res.json(await (activity ? withActivity(activity, work) : work()));
    } catch (err) {
      fail(res, err);
    }
  };

async function sse(res: Response, events: AsyncIterable<StreamEvent>) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  const send = (e: StreamEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  try {
    for await (const e of events) {
      if (res.destroyed) return;
      send(e);
    }
    send({ type: "done" });
  } catch (err) {
    if ((err as Error)?.name !== "AbortError") send({ type: "error", message: describeError(err) });
  } finally {
    res.end();
  }
}

const ctxOf = (req: Request): DocContext => ({
  title: "",
  mode: "general",
  audience: "",
  styleNotes: "",
  outline: [],
  ...(req.body?.context ?? {}),
});

// ---------------------------------------------------------------- settings & backends

app.get("/api/settings", (_req, res) => res.json(publicSettings()));
app.put("/api/settings", (req, res) => res.json(saveSettings(req.body as Settings)));

app.get(
  "/api/backends/status",
  json(async () => {
    const s = getSettings();
    return Promise.all(
      s.backends.map(async (b) => {
        const backend = backendById(b.id);
        const h = await backend.health();
        return { id: b.id, ...h, nativeWeb: backend.nativeWeb };
      }),
    );
  }),
);

// Test a configuration before saving it.
app.post(
  "/api/backends/test",
  json(async (req) => {
    const backend = createBackend(req.body);
    return { ...(await backend.health()), nativeWeb: backend.nativeWeb };
  }),
);

// ---------------------------------------------------------------- documents

app.get("/api/docs", (_req, res) => res.json(listDocs()));
app.post("/api/docs", (req, res) => res.json({ id: createDoc(req.body?.title ?? "Untitled", req.body?.mode ?? "technical") }));
app.get("/api/docs/:id", (req, res) => {
  try {
    res.json({ markdown: readDoc(req.params.id) });
  } catch {
    res.status(404).json({ error: "Not found" });
  }
});
app.put("/api/docs/:id", (req, res) => {
  try {
    writeDoc(req.params.id, String(req.body?.markdown ?? ""));
    res.json({ ok: true, savedAt: Date.now() });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});
app.delete("/api/docs/:id", (req, res) => {
  try {
    trashDoc(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// ---------------------------------------------------------------- the Amanuensis

const role = (r: Role) => backendFor(r);

app.post(
  "/api/review",
  json((req, _res, signal) => tasks.review(role("watcher"), ctxOf(req), String(req.body.passage ?? ""), String(req.body.before ?? ""), req.body.dismissed ?? [], signal), "Paragraph review"),
);

app.post(
  "/api/factcheck",
  json((req, _res, signal) => tasks.factCheck(role("researcher"), getSettings(), ctxOf(req), String(req.body.claim ?? ""), String(req.body.sentence ?? ""), signal), "Fact-check"),
);

app.post(
  "/api/research",
  json((req, _res, signal) => tasks.research(role("researcher"), getSettings(), ctxOf(req), String(req.body.passage ?? ""), String(req.body.question ?? ""), signal), "Research"),
);

app.post(
  "/api/docreview",
  json((req, _res, signal) => tasks.docReview(role("writer"), ctxOf(req), String(req.body.markdown ?? ""), signal), "Document review"),
);

app.post("/api/transform", (req, res) => {
  const signal = abortOnClose(res);
  const b = req.body;
  void withActivity(`Rewrite: ${String(b.instruction).slice(0, 60)}`, () => sse(res, tasks.transform(role("writer"), ctxOf(req), String(b.instruction), String(b.selection ?? ""), String(b.before ?? ""), String(b.after ?? ""), signal)));
});

app.post("/api/chat", (req, res) => {
  const signal = abortOnClose(res);
  const b = req.body;
  void withActivity("Chat", () => sse(res, tasks.chat(role("writer"), getSettings(), ctxOf(req), String(b.markdown ?? ""), (b.messages ?? []) as ChatTurn[], Boolean(b.web), signal)));
});

// ---------------------------------------------------------------- behind the scenes

app.get("/api/trace", (_req, res) => res.json(recentTraces()));
app.delete("/api/trace", (_req, res) => {
  clearTraces();
  res.json({ ok: true });
});
app.get("/api/trace/stream", (req, res) => {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  const send = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const onUpsert = (entry: unknown) => send({ type: "upsert", entry });
  const onClear = () => send({ type: "clear" });
  traceEvents.on("upsert", onUpsert);
  traceEvents.on("clear", onClear);
  const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
  req.on("close", () => {
    clearInterval(ping);
    traceEvents.off("upsert", onUpsert);
    traceEvents.off("clear", onClear);
  });
});

// ---------------------------------------------------------------- the built app (production)

const dist = path.resolve("dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.listen(PORT, "127.0.0.1", () => {
  console.log(`Amanuensis server on http://127.0.0.1:${PORT}`);
});
