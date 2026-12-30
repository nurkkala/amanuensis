import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import { localCandidate, identity, type Pending } from "../shared/privacy.js";
import type { BackendConfig } from "../shared/schemas.js";
import { offline } from "./offline.js";

type Access = {
  tab: string;
  trust: string;
  ask: boolean;
  headings: boolean;
  signal: AbortSignal;
};
const scope = new AsyncLocalStorage<Access>();
const waiting = new Map<
  string,
  { request: Pending; settle: (allow: boolean) => void }
>();
export const privacy = Router();
privacy.use((req, res, next) => {
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  scope.run(
    {
      tab: req.get("x-tab") ?? "",
      trust: req.get("x-local-model") ?? "",
      ask: req.get("x-cloud") === "ask",
      headings: false,
      signal: controller.signal,
    },
    next,
  );
});
privacy.get("/privacy/pending", (_req, res) => {
  res
    .set("Cache-Control", "no-store")
    .json(waiting.get(scope.getStore()!.tab)?.request ?? null);
});
privacy.post("/privacy/decision", (req, res) => {
  const item = waiting.get(scope.getStore()!.tab);
  if (!item || item.request.id !== req.body?.id) {
    res.sendStatus(409);
    return;
  }
  item.settle(req.body.allow === true);
  res.json({ ok: true });
});
export function headingsOnly<T>(fn: () => T) {
  const s = scope.getStore();
  if (!s || s.ask)
    throw Error(
      "Switch to Local only before using private curriculum planning.",
    );
  return scope.run({ ...s, headings: true }, fn);
}
export async function approve(
  destination: string,
  content: string,
  web: boolean,
  signal?: AbortSignal,
) {
  const s = scope.getStore();
  if (!s || !s.tab || offline || (!s.ask && !s.headings))
    throw Error(
      "External request blocked by Local only. Use the privacy control in the top bar.",
    );
  const { tab, headings } = s;
  if (waiting.has(tab))
    throw Error(
      "Another request is awaiting cloud approval. Try again after reviewing it.",
    );
  const cancel = signal ? AbortSignal.any([signal, s.signal]) : s.signal;
  cancel.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const deny = () => settle(false);
    const timer = setTimeout(deny, 120000);
    function settle(allow: boolean) {
      clearTimeout(timer);
      cancel.removeEventListener("abort", deny);
      waiting.delete(tab);
      if (allow && !cancel.aborted) resolve();
      else reject(Error("External request cancelled or expired."));
    }
    waiting.set(tab, {
      request: { id: randomUUID(), destination, content, web, headings },
      settle,
    });
    cancel.addEventListener("abort", deny, { once: true });
  });
  cancel.throwIfAborted();
}
export async function authorizeModel(
  b: BackendConfig,
  content: string,
  web: boolean,
  signal?: AbortSignal,
) {
  if (b.kind === "demo") return;
  if (localCandidate(b)) {
    if (scope.getStore()?.trust !== identity(b))
      throw Error("Confirm control of this model in the top bar before use.");
    return;
  }
  const name =
    b.kind === "claude-cli"
      ? "Claude CLI"
      : b.kind === "codex-cli"
        ? "Codex CLI"
        : b.baseUrl;
  await approve(name + " · " + (b.model || "default"), content, web, signal);
}
// The public-web helpers are also used outside HTTP handlers by standalone tests.
export async function publicWeb(
  destination: string,
  query: string,
  signal?: AbortSignal,
) {
  if (scope.getStore()) await approve(destination, query, true, signal);
}
