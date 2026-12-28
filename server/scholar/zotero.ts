// Zotero's local API (Settings → Advanced → "Allow other applications on this computer to
// communicate with Zotero"). Read-only, on this machine. Built to the documentation at
// https://www.zotero.org/support/dev/web_api/v3/local_api
import { cleanCsl } from "../../shared/csl";
import type { ZoteroItem } from "../../shared/scholarship";
import { CLIENT } from "./http";

const base = () => (process.env.AMANUENSIS_ZOTERO ?? "http://localhost:23119").replace(/\/+$/, "");

type Json = Record<string, unknown>;

async function zget(path: string, signal?: AbortSignal): Promise<unknown> {
  const limit = AbortSignal.timeout(8000);
  let res: Response;
  try {
    res = await fetch(`${base()}/api/${path}`, { signal: signal ? AbortSignal.any([signal, limit]) : limit, headers: { "user-agent": CLIENT, "zotero-api-version": "3" } });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new Error(limit.aborted ? "Zotero took too long to answer." : "Zotero isn't running. Open it, then try again.");
  }
  if (res.status === 403) throw new Error("Zotero is running but doesn't allow this yet. In Zotero, open Settings → Advanced and turn on “Allow other applications on this computer to communicate with Zotero”.");
  if (res.status === 404) throw new Error("This version of Zotero has no local API. Update to Zotero 7 or later.");
  if (!res.ok) throw new Error(`Zotero returned ${res.status}.`);
  return res.json();
}

/** Items from `format=json&include=csljson,data`. Notes and attachments have no place in a bibliography. */
export function fromZotero(body: unknown, library: string): ZoteroItem[] {
  return (Array.isArray(body) ? (body as Json[]) : []).flatMap((entry) => {
    const data = (entry.data ?? {}) as Json;
    const csl = (Array.isArray(entry.csljson) ? entry.csljson[0] : entry.csljson) as Json | undefined;
    if (!csl || /^(note|attachment|annotation)$/.test(String(data.itemType ?? ""))) return [];
    const item = cleanCsl(csl);
    if (!item.title) return [];
    // A key set in Zotero (its own field, or Better BibTeX's line in Extra) is one the author knows.
    const key = String(data.citationKey ?? csl["citation-key"] ?? String(data.extra ?? "").match(/^\s*citation key:\s*(\S+)/im)?.[1] ?? "");
    delete item["citation-key"];
    if (key) item.id = key;
    // Extra is a catch-all; as a CSL note it would be printed by some styles.
    if (item.note && String(data.extra ?? "").trim()) delete item.note;
    return [{ key: String(entry.key ?? ""), library, item }];
  });
}

/** Search the author's library, and any group libraries, for a title, creator or year. With no words: the newest items. */
export async function searchZotero(q: string, signal?: AbortSignal): Promise<ZoteroItem[]> {
  const query = `items/top?format=json&include=csljson,data&limit=25${q.trim() ? `&qmode=titleCreatorYear&q=${encodeURIComponent(q.trim())}` : "&sort=dateAdded&direction=desc"}`;
  const mine = fromZotero(await zget(`users/0/${query}`, signal), "My library");
  if (!q.trim()) return mine;
  const groups = (await zget("users/0/groups", signal).catch(() => [])) as { id?: number; data?: { name?: string } }[];
  const others = await Promise.all(
    (Array.isArray(groups) ? groups : [])
      .filter((g) => Number.isInteger(g.id))
      .slice(0, 10)
      .map((g) => zget(`groups/${g.id}/${query}`, signal).then((b) => fromZotero(b, g.data?.name ?? "Group library"), () => [])),
  );
  return [...mine, ...others.flat()].slice(0, 60);
}
