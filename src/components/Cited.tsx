import { createContext, useCallback, useContext, useMemo } from "react";
import { partLevels } from "../../shared/curriculum";
import { headingCitations, decorateCitations } from "../lib/headingCitations";
import { jumpToSection } from "../lib/outline";
import type { Step } from "../lib/course";
import type { Node as PMNode } from "@tiptap/pm/model";
import { pictureClick } from "../lib/webPictures";
import { useMarkdownHtml } from "./common";

export function useCitations(id: string, doc: PMNode, meta: Parameters<typeof partLevels>[0]) {
  return useMemo(() => ({ id, ...headingCitations(doc, partLevels(meta)) }), [id, doc, meta]);
}
export const CitationContext = createContext<ReturnType<typeof useCitations> | null>(null);

export function Cited({ text, markdown = false }: { text: string; markdown?: boolean }) {
  const index = useContext(CitationContext);
  const made = useMarkdownHtml(markdown ? text : "");
  const html = markdown ? made : null;
  const render = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      if (html === null) node.textContent = text;
      else node.innerHTML = html;
      if (index) decorateCitations(node, index, jumpToSection);
    },
    [index, text, html],
  );
  return markdown ? <div className="md" onClick={pictureClick} ref={render} /> : <span ref={render} />;
}

// A supporting passage already has a button, and can identify a repeated title by position.
export function StepPill({ step }: { step: Step }) {
  const index = useContext(CitationContext);
  const location = index?.locations[step.heading];
  if (!location || index?.id !== step.chapter.id || location.title !== step.title) return null;
  return (
    <span className="heading-cite" data-section-tone={location.tone}>
      <span>{location.label}</span>
    </span>
  );
}

export function LocationTitle({ pos, title }: { pos: number; title: string }) {
  const location = useContext(CitationContext)?.locations.find((h) => h.pos === pos);
  if (!location || location.label === title) return <>{title}</>;
  return (
    <>
      <button
        type="button"
        className="heading-cite"
        data-section-tone={location.tone}
        aria-label={"Go to " + location.label + " — " + title}
        onClick={() => jumpToSection(pos)}
      >
        <span>{location.label}</span>
      </button>{" "}
      — {title}
    </>
  );
}
