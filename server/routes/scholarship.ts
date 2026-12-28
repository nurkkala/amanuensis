// References: looking them up, finding papers, Zotero, and checking what citations claim.
import { Router } from "express";
import { identifyAll } from "../../shared/csl";
import { ctxOf, json } from "../http-helpers";
import { checkCitation } from "../scholar/check";
import type { CitedReference } from "../scholar/evidence";
import { searchPapers } from "../scholar/papers";
import { resolveIdentifier } from "../scholar/resolve";
import { searchZotero } from "../scholar/zotero";
import { backendFor } from "../settings";

export const scholarship = Router();

const words = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

scholarship.post(
  "/resolve",
  json(async (req, _res, signal) => {
    const ids = identifyAll(words(req.body?.text, 20_000));
    if (!ids) throw new Error("That isn't a DOI, arXiv number, PMID, ISBN or link.");
    // Each service has its own queue, so this doesn't rush any of them.
    return Promise.all(ids.slice(0, 50).map((id) => resolveIdentifier(id, signal)));
  }, "Add reference"),
);

scholarship.post(
  "/search",
  json(async (req, _res, signal) => {
    const query = words(req.body?.query, 500);
    if (!query) throw new Error("Type a title, author or topic to search for.");
    // By hand, ask everyone: the words may be a title or an author, which say nothing of the field.
    const r = await searchPapers(query, { sources: ["crossref", "openalex", "pubmed", "arxiv"], limit: 10, signal });
    return { ...r, papers: r.papers.slice(0, 15) };
  }, "Find papers"),
);

scholarship.get(
  "/zotero",
  json((req, _res, signal) => searchZotero(words(req.query.q, 200), signal)),
);

scholarship.post(
  "/check",
  json(async (req, _res, signal) => {
    const b = req.body ?? {};
    const reference = b.reference as CitedReference | undefined;
    const statement = words(b.statement, 3000);
    if (!statement || !reference || typeof reference !== "object") throw new Error("Nothing to check.");
    const docId = /^[\w-]{1,120}$/.test(String(b.docId ?? "")) ? String(b.docId) : "";
    return checkCitation(backendFor("researcher"), ctxOf(req), { docId, statement, paragraph: words(b.paragraph, 6000), reference: { ...reference, id: String(reference.id ?? "") }, others: Number(b.others) || 0 }, signal);
  }, "Citation check"),
);
