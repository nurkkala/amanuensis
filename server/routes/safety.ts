// Documents: loading and saving without losing anything, history, notes and trash.
import { Router, type Request, type Response } from "express";
import { VERSION_KINDS, type SaveRequest, type VersionKind } from "../../shared/safety.js";
import { readState, writeState } from "../doc-state.js";
import { revision, createDoc, currentRev, docExists, listDocs, listTrash, loadDoc, readDoc, restoreTrashed, saveDoc, sidecarDir, trashDoc } from "../docs.js";
import { listVersions, readVersion, snapshot } from "../history.js";

export const safetyRoutes = Router();

type Handler = (req: Request<Record<string, string>>, res: Response) => unknown;

/** Run a handler, answering with what it returns; a missing file is a 404. */
const answer = (fn: Handler) => (req: Request<Record<string, string>>, res: Response) => {
  try {
    const result = fn(req, res);
    if (!res.headersSent) res.json(result);
  } catch (err) {
    const { code, message } = err as NodeJS.ErrnoException;
    if (code === "ENOENT") res.status(404).json({ error: "Not found" });
    // The disk failing (full, read-only) is the server's problem; anything else is a bad request.
    else res.status(code ? 500 : 400).json({ error: message });
  }
};

/** The document's sidecar folder; refuses documents that don't exist, so nothing revives a deleted one. */
function sidecar(id: string) {
  if (!docExists(id)) throw Object.assign(new Error("Not found"), { code: "ENOENT" });
  return sidecarDir(id);
}

safetyRoutes.get("/docs", answer(() => listDocs()));
safetyRoutes.post("/docs", answer((req) => ({ id: createDoc(String(req.body?.title ?? "Untitled"), String(req.body?.mode ?? "technical"), String(req.body?.purpose ?? ""), String(req.body?.level ?? "")) })));
safetyRoutes.get("/docs/:id", answer((req) => loadDoc(req.params.id)));
safetyRoutes.get(
  "/docs/:id/rev",
  answer((req, res) => {
    const rev = currentRev(req.params.id);
    return rev === null ? res.status(404).json({ error: "Not found" }) : { rev };
  }),
);
safetyRoutes.put(
  "/docs/:id",
  answer((req, res) => {
    const b = (req.body ?? {}) as SaveRequest;
    const result = saveDoc(req.params.id, { ...b, keep: b.keep && VERSION_KINDS.includes(b.keep) ? b.keep : undefined });
    return result.ok ? result : res.status(409).json({ ...result, error: "The document changed since it was opened here." });
  }),
);
safetyRoutes.delete(
  "/docs/:id",
  answer((req) => {
    trashDoc(req.params.id);
    return { ok: true };
  }),
);

// ------------------------------------------------------------------ history

safetyRoutes.get("/docs/:id/history", answer((req) => listVersions(sidecar(req.params.id))));
safetyRoutes.get("/docs/:id/history/:version", answer((req) => ({ markdown: readVersion(sidecar(req.params.id), req.params.version) })));
safetyRoutes.post(
  "/docs/:id/history",
  answer((req) => {
    const dir = sidecar(req.params.id);
    const { markdown, kind, name } = (req.body ?? {}) as { markdown?: unknown; kind?: VersionKind; name?: unknown };
    if (!kind || !VERSION_KINDS.includes(kind)) throw new Error("Unknown kind of version");
    return { id: snapshot(dir, typeof markdown === "string" ? markdown : readDoc(req.params.id), kind, String(name ?? "").trim()) };
  }),
);
/** Go back to a version. What it replaces is kept first, so this can be undone. */
safetyRoutes.post(
  "/docs/:id/history/:version/restore",
  answer((req, res) => {
    const markdown = readVersion(sidecar(req.params.id), req.params.version);
    const { base, session, seq } = (req.body ?? {}) as SaveRequest;
    const result = saveDoc(req.params.id, { markdown, base: base ?? "", session, seq, keep: "restore" });
    return result.ok ? { ...result, markdown } : res.status(409).json({ ...result, error: "The document has just changed; look again before restoring." });
  }),
);

// ------------------------------------------------------------------ notes, chat and research

safetyRoutes.get("/docs/:id/state", answer((req) => {
  const state = readState(sidecar(req.params.id)) ?? {};
  return { state, rev: revision(JSON.stringify(state)) };
}));
safetyRoutes.put(
  "/docs/:id/state",
  answer((req) => {
    const dir = sidecar(req.params.id);
    const { state, base, session } = req.body ?? {};
    if (typeof base !== "string" || typeof session !== "string" || !/^[a-z0-9]{1,32}$/.test(session)) throw new Error("Invalid notes revision");
    const current = revision(JSON.stringify(readState(dir) ?? {}));
    const rev = revision(JSON.stringify(state ?? {}));
    if (base !== current && rev !== current) {
      const name = "state-conflict-" + session + ".json";
      writeState(dir, state, name);
      return { conflict: true, copy: ".amanuensis/" + req.params.id + "/" + name };
    }
    writeState(dir, state);
    return { conflict: false, rev };
  }),
);

// ------------------------------------------------------------------ trash

safetyRoutes.get("/trash", answer(() => listTrash()));
safetyRoutes.post("/trash/:id/restore", answer((req) => ({ id: restoreTrashed(req.params.id) })));
