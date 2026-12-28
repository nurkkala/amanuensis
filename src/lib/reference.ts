// Between a reference as Pandoc's YAML holds it (CSL) and the simple strings the app shows.
import { allAuthors, arxivId, cleanDoi, dateText, doiUrl, escapeMarkdown, escapeUrl, makeKey, namesOf, parseDate, plainText, sameWork, sanitizeKey, uniqueKey, type CslItem } from "../../shared/csl";
import type { Reference } from "./doc";

const VIEW = ["title", "URL", "author", "issued", "accessed", "note"] as const;

function view(raw: CslItem): Pick<Reference, (typeof VIEW)[number]> {
  const doi = cleanDoi(raw.DOI);
  return {
    title: plainText(raw.title),
    URL: plainText(raw.URL ?? raw.url) || (doi ? doiUrl(doi) : ""),
    author: typeof raw.author === "string" ? raw.author : allAuthors(raw.author),
    issued: dateText(raw.issued),
    accessed: dateText(raw.accessed),
    note: plainText(raw.note),
  };
}

/** A front-matter entry as a Reference. The entry itself is kept whole in `csl`, unknown fields included. */
export function referenceFromCsl(raw: CslItem): Reference {
  return { id: String(raw.id ?? ""), ...view(raw), csl: raw };
}

/** A Reference as a front-matter entry. An entry nobody touched comes out exactly as it went in. */
export function referenceToCsl(r: Reference): CslItem {
  const { id: _id, type, ...rest } = (r.csl ?? {}) as CslItem;
  const out: CslItem = { id: r.id, ...(type !== undefined || !r.csl ? { type: type ?? "webpage" } : {}), ...rest };
  const was = r.csl ? view(r.csl) : null;
  for (const k of VIEW) {
    if (r[k] === (was?.[k] ?? "")) continue;
    if (!r[k]) delete out[k];
    else if (k === "author") out.author = namesOf(r.author);
    else if (k === "issued" || k === "accessed") out[k] = parseDate(r[k]) ?? { literal: r[k] };
    else out[k] = k === "URL" ? escapeUrl(r.URL) : escapeMarkdown(r[k]);
  }
  return out;
}

export interface Added {
  ref: Reference;
  /** "new", "updated" (a bare link became a full entry) or "existing". */
  how: "new" | "updated" | "existing";
}

/** Add an entry to a list, unless the same work is already there. */
export function mergeReference(refs: Reference[], item: CslItem): { refs: Reference[]; added: Added } {
  const { id: wanted, ...rest } = item;
  // The abstract is only worth the space in the file if it couldn't be looked up again.
  if (cleanDoi(rest.DOI) || arxivId(rest) || rest.PMID) delete rest.abstract;
  const dup = refs.find((r) => sameWork(referenceToCsl(r), rest));
  if (dup) {
    const old = referenceToCsl(dup);
    const thin = !namesOf(old.author).length && !old.DOI && !old["container-title"];
    if (!thin || !(namesOf(rest.author).length || rest.DOI)) return { refs, added: { ref: dup, how: "existing" } };
    const ref = referenceFromCsl({ ...old, ...rest, id: dup.id });
    return { refs: refs.map((r) => (r === dup ? ref : r)), added: { ref, how: "updated" } };
  }
  const taken = refs.map((r) => r.id);
  const own = wanted ? sanitizeKey(wanted) : "";
  const ref = referenceFromCsl({ id: own ? uniqueKey(own, taken) : makeKey(rest, taken), ...rest });
  return { refs: [...refs, ref], added: { ref, how: "new" } };
}
