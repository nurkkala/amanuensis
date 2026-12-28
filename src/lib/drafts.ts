// Unsaved text kept in the browser when it couldn't be saved: the page was closing, the
// server was away, or the file had changed elsewhere. Offered when the document is next opened.
export interface Draft {
  docId: string;
  session: string;
  markdown: string;
  base: string | null;
  seq: number;
  at: number;
  /** A last save was sent as the page closed; it may well have arrived. */
  sent?: boolean;
}

const PREFIX = "am-draft:";
const key = (docId: string, session: string) => `${PREFIX}${docId}:${session}`;

/** Store a draft. False if the browser wouldn't take it (storage full or off). */
export function putDraft(d: Draft, store: Storage = localStorage): boolean {
  const text = JSON.stringify(d);
  try {
    store.setItem(key(d.docId, d.session), text);
    return true;
  } catch {
    // Make room: drop the oldest drafts of other documents, but never this document's.
    try {
      const others = allDrafts(store).filter((x) => x.docId !== d.docId && Date.now() - x.at > 14 * 86_400_000);
      if (!others.length) return false;
      for (const x of others) dropDraft(x, store);
      store.setItem(key(d.docId, d.session), text);
      return true;
    } catch {
      return false;
    }
  }
}

export function dropDraft(d: { docId: string; session: string }, store: Storage = localStorage) {
  try {
    store.removeItem(key(d.docId, d.session));
  } catch {
    /* storage is off */
  }
}

function allDrafts(store: Storage): Draft[] {
  const out: Draft[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (!k?.startsWith(PREFIX)) continue;
    try {
      const d = JSON.parse(store.getItem(k) ?? "") as Draft;
      if (typeof d.markdown === "string" && typeof d.docId === "string" && typeof d.session === "string") out.push(d);
    } catch {
      /* not one of ours, or damaged */
    }
  }
  return out;
}

/** This document's drafts, newest first. */
export function draftsFor(docId: string, store: Storage = localStorage): Draft[] {
  try {
    return allDrafts(store).filter((d) => d.docId === docId).sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

/** Did this draft reach the file after all? */
export function landed(d: Draft, doc: { markdown: string; writers: Record<string, number> }): boolean {
  return d.markdown === doc.markdown || (doc.writers[d.session] ?? -1) >= d.seq;
}
