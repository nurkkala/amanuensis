import { Cited } from "./Cited";
import { useEffect, useRef, useState } from "react";
import type { Packet } from "../../shared/investigation";
import { compareFindings, type FollowUp } from "../lib/recheck";

type Props = {
  version: object;
  items: string[];
  links?: boolean;
  follow?: FollowUp;
  facts: Packet["facts"];
  next: string;
  gaps?: string[];
  why?: string;
};

export function Recheck({ version, items, links, follow, facts, next, gaps, why }: Props) {
  const [opening] = useState(() => ({ items, version }));
  const { removed, added } = compareFindings(opening.items, items);
  const target = useRef<HTMLDivElement>(null);
  const topic = follow?.topic;
  useEffect(() => {
    if (follow) target.current?.scrollIntoView({ block: "nearest" });
  }, [follow]);
  const reply =
    topic === "next"
      ? next
      : topic === "gaps"
        ? gaps?.join("\n") || "No gaps flagged by this check."
        : topic === "why"
          ? why || facts[0]?.result
          : facts.find((f) => f.tool === topic)?.result;
  if (!follow && version === opening.version && !removed.length && !added.length) return null;
  const lost = links ? "Removed" : "Cleared";
  return (
    <div className="desk-recheck" role="status" ref={target}>
      {follow && (
        <>
          <strong>{follow.question}</strong>
          {reply && (
            <p style={{ whiteSpace: "pre-wrap" }}>
              <Cited text={reply} />
            </p>
          )}
        </>
      )}
      {(version !== opening.version || topic === "changes" || added.length > 0 || removed.length > 0) && (
        <>
          <p>
            Rechecked · {removed.length} {lost.toLowerCase()} · {added.length} new · {items.length}{" "}
            {links ? "links now" : "remaining"}
          </p>
          {removed.length || added.length ? (
            <details key={follow?.key} open={topic === "changes"}>
              <summary>What changed?</summary>
              {removed.map((s, i) => (
                <p key={"r" + i}>
                  {lost} · <Cited text={s} />
                </p>
              ))}
              {added.map((s, i) => (
                <p key={"a" + i}>
                  New · <Cited text={s} />
                </p>
              ))}
            </details>
          ) : (
            topic === "changes" && <p>The findings match the opening check.</p>
          )}
        </>
      )}
    </div>
  );
}
