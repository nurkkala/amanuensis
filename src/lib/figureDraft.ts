import {guardedRequest} from "./privacy";
// Figures written by an AI: ask, check by drawing it, and ask once more with the mistake if need be.
import type { FigureDraft, FigureRequest } from "../../shared/authoring";
import type { FigureLanguage } from "../../shared/figures";
import type { Author } from "../../shared/schemas";
import { docContext } from "./app";
import { drawFigure, FigureError, type DrawnFigure } from "./figures";

export interface DraftRequest {
  language?: FigureLanguage;
  /** What to draw, or what to change. May be empty when there's a selection. */
  description?: string;
  selection?: string;
  nearby?: string;
  /** Revise this figure instead of drawing a new one. */
  existing?: { source: string; caption: string };
  /** How to differ from other designs for the same request. */
  approach?: string;
  /** What the author asked for before, oldest first. */
  earlier?: string[];
  /** The backend to use, when it isn't the usual one. */
  backend?: string;
  /** Looks over the source before it's drawn; throws a FigureError to send it back. */
  check?: (source: string) => void;
}

type Answer = FigureDraft & { author?: Author };

export interface DraftedFigure extends Answer {
  language: FigureLanguage;
  drawn: DrawnFigure;
}

/** Both attempts had a mistake. `source` is the second one. */
export class FigureDraftError extends Error {
  constructor(
    message: string,
    public source: string,
  ) {
    super(message);
  }
}

async function ask(request: FigureRequest & { backend?: string }, signal?: AbortSignal): Promise<Answer> {
  const res = await guardedRequest("/api/authoring/figure", { method: "POST", signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ context: docContext(), ...request }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `${res.status} ${res.statusText}`);
  return data as Answer;
}

/** Write a figure's source with the model chosen for figures. What comes back has been drawn, so it's known to work. */
export async function draftFigure(r: DraftRequest, signal?: AbortSignal, asker = ask): Promise<DraftedFigure> {
  const language = r.language ?? "mermaid";
  const request: FigureRequest & { backend?: string } = { language, description: r.description ?? "", selection: r.selection ?? "", nearby: r.nearby ?? "", existing: r.existing, approach: r.approach, earlier: r.earlier, backend: r.backend };
  for (let attempt = 1; ; attempt++) {
    const draft = await asker(request, signal);
    try {
      r.check?.(draft.source);
      return { ...draft, language, drawn: await drawFigure(language, draft.source) };
    } catch (err) {
      if (!(err instanceof FigureError)) throw err;
      const error = err.line ? `Line ${err.line}: ${err.message}` : err.message;
      if (attempt === 2) throw new FigureDraftError(`The figure had a mistake that couldn't be put right (${error}) Try again, or describe it differently.`, draft.source);
      request.failed = { source: draft.source, error };
    }
  }
}
