import { NavigationArrows, useMapTrail } from "./NavigationArrows";
import { Cited, StepPill } from "./Cited";
import { Recheck } from "./Recheck";
import type { FollowUp } from "../lib/recheck";
import { conceptAnswer } from "../lib/investigations";
import { AskReader } from "./Interpretation";
import { trace } from "./openTrace";
import { GraphDetails } from "./FocusGraph";
import { useState } from "react";
import type { AtlasIndex } from "../lib/atlas";
import type { Step } from "../lib/course";
import { ConceptMap, type Arc } from "./ConceptMap";
import { openDialog } from "./common";
import "../styles/atlas.css";

type Props = {
  follow?: FollowUp;
  index: AtlasIndex;
  initial: string;
  onQuery?: (query: string) => void;
  visit: (step: Step) => void;
  close?: () => void;
};

export default function DeskGraph({ index, initial, visit, close, follow, onQuery }: Props) {
  function lookup(query: string) {
    const q = query.toLowerCase().trim();
    return {
      query,
      term: q ? (index.terms.find((t) => t === q) ?? index.terms.find((t) => t.includes(q)) ?? q) : "",
    };
  }
  const [{ query, term, prior }, select] = useState(() => ({
    ...lookup(initial),
    prior: undefined as FollowUp | undefined,
  }));
  const [destination, arrive] = useState<string | null>(initial);
  const navigation = useMapTrail(
    JSON.stringify(destination),
    {label: term || "Concepts", query, destination, prior},
    place => {
      arrive(place.destination);
      onQuery?.(place.query);
      select({...lookup(place.query), prior: place.prior});
    },
  );
  function set(value: string, typing = false) {
    arrive(typing ? null : value);
    onQuery?.(value);
    select({ ...lookup(value), prior: follow });
  }
  const matches = index.terms;
  const hits = [...(index.hits.get(term) ?? [])].sort(
    (a, b) => Number(b.relation === "Defines") - Number(a.relation === "Defines"),
  );
  const answer = conceptAnswer(term, hits);
  const check = {
    capability: "graph" as const,
    canAsk: !!hits.length,
    focus: term,
    question: "Where does “" + term + "” appear?",
    answer: answer.answer,
    next: answer.next,
    facts: answer.facts,
  };
  const arcs: Arc[] = hits.map((h) => ({
    incoming: true,
    title: h.step.title,
    detail: h.snippet,
    label: h.relation,
    open: () => {
      close?.();
      visit(h.step);
    },
  }));
  const related = index.relations.filter((r) => r.label !== "Shares term" && (r.to === term || r.from === term));
  const family = index.relations.filter((r) => r.to === term && r.label === "Shares term");
  if (family.length)
    arcs.unshift(
      ...family.map((r) => ({
        incoming: true,
        title: r.from,
        detail: r.evidence.title,
        label: "Shares term",
        open: () => set(r.from),
      })),
    );
  return (
    <section aria-label="Concept connections" className="desk-graph">
      <div className="atlas-bar">
        <NavigationArrows name="Concept" state={navigation} />
        <input
          type="search"
          aria-label="Find a concept"
          placeholder="Find a concept"
          value={query}
          onChange={(e) => set(e.target.value, true)}
        />
        {!close && (
          <button
            className="btn btn-small"
            onClick={() =>
              void openDialog({
                title: "Concept connections",
                wide: true,
                body: (dismiss) => (
                  <div className="modal-body">
                    <DeskGraph index={index} initial={query} visit={visit} close={() => dismiss(null)} />
                  </div>
                ),
              })
            }
          >
            Expand ↗
          </button>
        )}
      </div>
      {term && !close && (
        <Recheck
          check={check}
          key={term}
          version={index}
          links
          follow={prior === follow ? undefined : follow}
          next={answer.next}
          why={answer.facts.map((f) => f.result).join("\n")}
          gaps={[
            ...(!hits.some((h) => h.relation === "Defines") ? ["No standalone definition found."] : []),
            ...hits.filter((h) => h.early).map((h) => "Early use · " + h.step.section),
          ]}
          items={[
            ...hits.map((h) =>
              [h.step.section, h.relation, h.snippet, h.early ? "Early use" : ""].filter(Boolean).join(" · "),
            ),
            ...[...related, ...family].map((r) => [r.from, r.label, r.to, r.evidence.section].join(" · ")),
          ]}
        />
      )}
      {!query.trim() && matches.length ? (
        <>
          <p>Which term would you like to follow?</p>
          {matches.map((t) => (
            <button key={t} className="passage-link" onClick={() => set(t)}>
              {t}
            </button>
          ))}
        </>
      ) : term && arcs.length ? (
        <>
          <p>
            <Cited text={answer.answer + " " + answer.next} />
          </p>
          <ConceptMap key={term} compact={!close} term={term} arcs={arcs} />
          <small>Follow a section to read it. Arrows point from the section to the term it defines or uses.</small>
          <button
            className="passage-link"
            onClick={() => {
              close?.();
              trace("Atlas", undefined, undefined, undefined, term);
            }}
          >
            Explore impact and other documents ↗
          </button>
          {related.length > 0 && (
            <GraphDetails label="Related concepts">
              <ConceptMap
                key={"related" + term}
                term={term}
                compact={!close}
                arcs={related.map((r) => {
                  const incoming = r.to === term;
                  const other = incoming ? r.from : r.to;
                  return {
                    incoming,
                    title: other,
                    label: r.label,
                    detail: r.evidence.title,
                    open: () => set(other),
                  };
                })}
              />
            </GraphDetails>
          )}
          {hits.length > 0 && (
            <details>
              <summary>Read matching passages</summary>
              {hits.map((h, i) => (
                <button
                  className="passage-link"
                  key={i}
                  onClick={() => {
                    close?.();
                    visit(h.step);
                  }}
                >
                  <b>
                    <StepPill step={h.step} />
                    {h.step.title} · {h.relation}
                  </b>
                  {h.snippet}
                </button>
              ))}
            </details>
          )}
          {!close && <AskReader check={check} question={"Where should I introduce " + term + "?"} />}
        </>
      ) : (
        <p>I couldn't find a definition or a use of that term. Try a shorter phrase.</p>
      )}
    </section>
  );
}
