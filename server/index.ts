import {batchRoutes} from "./routes/batch.js";
import { rewriteRoutes } from "./routes/rewrite.js";
import express from "express";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { Backend } from "./backends/types.js";
import type { Role, Settled, StreamEvent } from "../shared/schemas.js";
import type { ChatTurn } from "./backends/types.js";
import { describeError } from "./errors.js";
import { abortOnClose, ctxOf, errorPage, json, sse } from "./http-helpers.js";
import { localOnly } from "./local-only.js";
import { libraryTextFor } from "./library/store.js";
import { authoring } from "./routes/authoring.js";
import { safetyRoutes } from "./routes/safety.js";
import { scholarship } from "./routes/scholarship.js";
import { registerCitationTextProvider } from "./scholar/evidence.js";
import { checksRouter, styleContext } from "./routes/checks.js";
import { readCodexLimits } from "./backends/cli.js";
import { stopProgramsOnExit } from "./subprocess.js";
import { usageReport } from "./usage.js";
import { backendById, backendFor, createBackend, getSettings, publicSettings, resolveBackendKey, saveSettings } from "./settings.js";
import { checkBackend } from "./settings-check.js";
import { libraryRouter } from "./routes/sources.js";
import { studio } from "./routes/studio.js";
import { exportRouter } from "./routes/export.js";
import * as tasks from "./tasks.js";
import { clearTraces, recentTraces, traceSummary, removeTrace, traceEvents, withActivity, withFlow } from "./trace.js";

import { samples } from "./routes/samples.js";
import {production} from "./routes/production.js";
import {workshop} from "./routes/workshop.js";
import {reviewers} from "../shared/workshop.js";
const app = express();
import {offline,isolate} from "./offline.js";
app.use(localOnly);
if(offline){
 isolate();
 app.use((_req,res,next)=>{
 res.set("Content-Security-Policy","default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; worker-src 'self' blob:; frame-src 'self' blob:; object-src 'none'; form-action 'none'; base-uri 'none'");
 next();
 });
 const blocked=(_req:express.Request,res:express.Response)=>res.status(403).json({error:"Unavailable in offline mode."});
 app.use(["/api/backends/test","/api/scholarship"],blocked);
 app.put("/api/settings",blocked);
}
app.use(express.json({ limit: "20mb" }));
import {contract} from "../shared/contracts.js";
app.use((req,res,next)=>{
 const schema=contract(req.method,req.path);
 if(schema){
 const result=schema[0].safeParse(req.body);
 if(!result.success){const issue=result.error.issues[0];res.status(400).json({error:issue.path.join(".")+" "+issue.message});return;}
 req.body=result.data;
 }
 next();
});
import {privacy} from "./privacy.js";
import {curriculum} from "./routes/curriculum.js";
app.use("/api", (req, _res, next) => withFlow(req.get("x-am-flow"), next), privacy, curriculum);
app.use(styleContext); // adds the style guide to the document context sent with AI requests
app.use("/api", safetyRoutes);
app.use("/api",production,batchRoutes,samples);
app.post("/api/workshop/:id",json(async req=>workshop(String(req.params.id),req.body)));
app.use("/api", authoring);
app.use("/api/library", libraryRouter);
app.use(checksRouter);
app.use("/api", rewriteRoutes);

const PORT = Number(process.env.PORT ?? 8787);

// ---------------------------------------------------------------- settings & backends

getSettings(); // the levels of curriculum material are needed from the first request
app.get("/api/settings", (_req, res) => res.json(publicSettings()));
app.put("/api/settings", (req, res) => {
  try {
    res.json(saveSettings(req.body));
  } catch (err) {
    res.status(400).json({ error: describeError(err) });
  }
});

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
    const backend = createBackend(resolveBackendKey(checkBackend(req.body)));
    return { ...(await backend.health()), nativeWeb: backend.nativeWeb };
  }),
);

// ---------------------------------------------------------------- Amanuensis

import { investigate } from "./investigate.js";
const role = (r: Role) => backendFor(r);
app.post("/api/investigate",json((req,_res,signal)=>investigate(role("writer"), req.body,signal),"Investigate a passage"));

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
const settledOf = (b: Record<string, unknown>): Settled => ({
  dismissed: strings(b.dismissed),
  accepted: (Array.isArray(b.accepted) ? b.accepted : []).filter((a) => typeof a?.was === "string" && typeof a?.now === "string"),
  changed: Array.isArray(b.changed) ? strings(b.changed) : undefined,
});

app.post(
  "/api/review",
  json((req, _res, signal) => tasks.review(role("watcher"), ctxOf(req), String(req.body.passage ?? ""), String(req.body.before ?? ""), settledOf(req.body), signal), "Paragraph review"),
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
  json((req, _res, signal) => tasks.docReview(backendFor("writer",req.body.backend), ctxOf(req), String(req.body.markdown ?? ""), signal, [Object.hasOwn(reviewers,req.body.reviewer)?reviewers[req.body.reviewer as keyof typeof reviewers]:"",req.body.focus].filter(Boolean).join("\n")), "Document review"),
);

app.post(
  "/api/outline",
  json((req, _res, signal) => {
    const b = req.body;
    const action = ["propose", "expand", "missing", "restructure", "revise"].includes(b.action) ? b.action : "propose";
    return tasks.outline(role("writer"), ctxOf(req), action, String(b.markdown ?? ""), String(b.description ?? ""), String(b.target ?? ""), signal, String(b.proposal ?? ""), String(b.instruction ?? ""));
  }, "Outline"),
);

app.post(
  "/api/alignment",
  json((req, _res, signal) => tasks.alignment(role("writer"), ctxOf(req), String(req.body.markdown ?? ""), signal), "Alignment check"),
);

/** An earlier version of the same rewrite, and what the author has asked for since. */
function previousOf(v: unknown): { text: string; asks: string[] } | undefined {
  const p = v as { text?: unknown; asks?: unknown } | undefined;
  const asks = Array.isArray(p?.asks) ? p.asks.map((a) => String(a).slice(0, 4000)).slice(-10) : [];
  return p && asks.length ? { text: String(p.text ?? ""), asks } : undefined;
}

/** Text from the writer, or from the backend picked for this request. A bad pick is reported like any other failure. */
async function* written(picked: unknown, work: (writer: Backend) => AsyncIterable<StreamEvent>) {
  yield* work(backendFor("writer", picked));
}

app.post("/api/transform", (req, res) => {
  const signal = abortOnClose(res);
  const b = req.body;
  void withActivity(`Rewrite: ${String(b.instruction).slice(0, 60)}`, () => sse(res, written(b.backend, (writer) => tasks.transform(writer, ctxOf(req), String(b.instruction), String(b.selection ?? ""), String(b.before ?? ""), String(b.after ?? ""), b.placement === "insert" ? "insert" : "replace", signal, Boolean(b.library), previousOf(b.previous)))));
});

app.post("/api/chat", (req, res) => {
  const signal = abortOnClose(res);
  const b = req.body;
  void withActivity("Chat", () => sse(res, written(b.backend, (writer) => tasks.chat(writer, getSettings(), ctxOf(req), String(b.markdown ?? ""), (b.messages ?? []) as ChatTurn[], Boolean(b.web), signal, String(b.librarySource ?? ""), b.desk===true))));
});

app.use("/api/export", exportRouter);
app.use("/api/scholarship", scholarship);
app.use("/api/studio", studio);

// The citation check reads attached files before looking for a source online.
registerCitationTextProvider(async (ref, { docId }) => {
  const found = docId ? libraryTextFor(docId, ref.id) : null;
  return found && { label: found.file.title, pages: found.pages };
});

// ---------------------------------------------------------------- usage

const LIMITS_EVERY = 15 * 60_000;
let limitsAsked = 0;
let asking: Promise<void> | null = null;
/** Codex can be asked for its limits at any time; Claude Code tells its own with each answer. */
function askLimits(minAge: number) {
  const codex = getSettings().backends.find((b) => b.kind === "codex-cli");
  if (!codex || asking || Date.now() - limitsAsked < minAge) return asking;
  limitsAsked = Date.now();
  asking = readCodexLimits(codex.command)
    .catch(() => {}) // not installed or not signed in: there's nothing to show
    .finally(() => (asking = null));
  return asking;
}
app.get(
  "/api/usage",
  json(async (req) => {
    const asked = askLimits(req.query.fresh ? 5_000 : LIMITS_EVERY);
    if (req.query.fresh) await asked;
    return usageReport();
  }),
);

// ---------------------------------------------------------------- behind the scenes

app.get("/api/trace", (_req, res) => res.json(recentTraces()));
app.delete("/api/trace", (_req, res) => {
  clearTraces();
  res.json({ ok: true });
});
app.delete("/api/trace/:id", (req, res) => {
  if (removeTrace(req.params.id)) res.json({ ok: true });
  else res.status(404).json({ error: "That exchange is still going, or is gone already." });
});
app.get("/api/trace/stream", (req, res) => {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  const send = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const summary = req.query.view === "summary";
  if (summary) send({ type: "snapshot", entries: recentTraces().map(traceSummary) });
  const onUpsert = (entry: ReturnType<typeof traceSummary>) => send({ type: "upsert", entry: summary ? traceSummary(entry) : entry });
  const onClear = () => send({ type: "clear" });
  const onRemove = (id: string) => send({ type: "remove", id });
  traceEvents.on("upsert", onUpsert);
  traceEvents.on("clear", onClear);
  traceEvents.on("remove", onRemove);
  const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
  req.on("close", () => {
    clearInterval(ping);
    traceEvents.off("upsert", onUpsert);
    traceEvents.off("clear", onClear);
    traceEvents.off("remove", onRemove);
  });
});

// Only the selected exchange needs its prompts and streaming output.
app.get("/api/trace/:id/detail", (req, res) => {
  const entry = recentTraces().find(e => e.id === req.params.id);
  if (!entry) return res.sendStatus(404);
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  const send = (data: unknown) => res.write("data: " + JSON.stringify(data) + "\n\n");
  send({ entry });
  if (entry.status !== "running") return res.end();
  let { raw, output } = entry;
  const changed = (next: typeof entry) => {
    if (next !== entry) return;
    if (next.status !== "running" || !next.raw.startsWith(raw) || !next.output.startsWith(output)) send({ entry: next });
    else send({ raw: next.raw.slice(raw.length), output: next.output.slice(output.length) });
    ({ raw, output } = next);
    if (next.status !== "running") res.end();
  };
  const clear = () => res.end();
  traceEvents.on("upsert", changed);
  traceEvents.on("clear", clear);
  res.on("close", () => {
    traceEvents.off("upsert", changed);
    traceEvents.off("clear", clear);
  });
  return;
});

// ---------------------------------------------------------------- the built app (production)

const dist = path.resolve("dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use(errorPage);

stopProgramsOnExit();
const server = app.listen(PORT, "127.0.0.1", () => {
  console.log(`Amanuensis server on http://127.0.0.1:${(server.address() as AddressInfo).port}`); // PORT=0 picks a free one
});
