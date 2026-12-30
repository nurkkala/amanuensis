import type { CslItem } from "../../shared/csl";
import type { DocContext } from "../../shared/schemas";
import type { CitationResult, PaperSearch, Resolved, ZoteroItem } from "../../shared/scholarship";

import {call as request} from "./api";
const call=<T>(path:string,body?:unknown,signal?:AbortSignal)=>request<T>(body===undefined?"GET":"POST","/api/scholarship/"+path,body,signal);

export const scholarApi = {
  resolve: (text: string, signal?: AbortSignal) => call<Resolved[]>("resolve", { text }, signal),
  search: (query: string, signal?: AbortSignal) => call<PaperSearch>("search", { query }, signal),
  zotero: (q: string, signal?: AbortSignal) => call<ZoteroItem[]>(`zotero?q=${encodeURIComponent(q)}`, undefined, signal),
  check: (b: { context: DocContext; docId: string; statement: string; paragraph: string; reference: CslItem; others: number }, signal?: AbortSignal) => call<CitationResult>("check", b, signal),
};
