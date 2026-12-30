import {contract} from "../../shared/contracts";
import type { LoadedDoc, SaveRequest, SaveResult, TrashItem, VersionInfo, VersionKind } from "../../shared/safety";

async function call<T>(method: string, url: string, body?: unknown, init: RequestInit = {}): Promise<{ status: number; data: T }> {
  const res = await fetch(url, {
    method,
    cache: "no-store",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    ...init,
  });
  const data = (await res.json().catch(() => null)) as T;
  // Vite's proxy answers for a server that's down, with a 5xx and no JSON.
  if (!res.ok && res.status !== 409 && res.status !== 404) throw new Error((data as { error?: string } | null)?.error ?? `Amanuensis's server isn't answering (${res.status}).`);
  if (res.ok && data === null) throw new Error("Amanuensis's server gave an unreadable answer.");
  const schema=res.ok?contract(method,url):undefined;
  return {status:res.status,data:schema?schema[1].parse(data) as T:data};
}

const must = <T,>(r: { status: number; data: T }): T => {
  if (r.status >= 400) throw new Error((r.data as { error?: string } | null)?.error ?? `${r.status}`);
  return r.data;
};

const doc = (id: string) => `/api/docs/${encodeURIComponent(id)}`;

export const safetyApi = {
  load: async (id: string) => must(await call<LoadedDoc>("GET", doc(id))),
  rev: async (id: string) => {
    const r = await call<{ rev: string }>("GET", `${doc(id)}/rev`);
    return r.status === 404 ? null : must(r).rev;
  },
  save: async (id: string, req: SaveRequest, init?: RequestInit): Promise<SaveResult> => {
    const r = await call<SaveResult>("PUT", doc(id), req, init);
    if (r.status === 409 && r.data && "conflict" in r.data) return r.data;
    return must(r);
  },
  versions: async (id: string) => must(await call<VersionInfo[]>("GET", `${doc(id)}/history`)),
  version: async (id: string, version: string) => must(await call<{ markdown: string }>("GET", `${doc(id)}/history/${version}`)).markdown,
  keep: async (id: string, kind: VersionKind, markdown?: string, name = "") => must(await call<{ id: string }>("POST", `${doc(id)}/history`, { kind, markdown, name })),
  restoreVersion: async (id: string, version: string, ticket: Pick<SaveRequest, "base" | "session" | "seq">) =>
    must(await call<{ rev: string; markdown: string }>("POST", `${doc(id)}/history/${version}/restore`, ticket)),
  state: async (id: string) => must(await call<{state: unknown; rev: string}>("GET", `${doc(id)}/state`)),
  saveState: async (id: string, state: unknown, base: string, session: string, init?: RequestInit) => must(await call<{ conflict: true; copy: string } | { conflict: false; rev: string }>("PUT", `${doc(id)}/state`, { state, base, session }, init)),
  trash: async () => must(await call<TrashItem[]>("GET", "/api/trash")),
  untrash: async (trashId: string) => must(await call<{ id: string }>("POST", `/api/trash/${encodeURIComponent(trashId)}/restore`, {})).id,
};
