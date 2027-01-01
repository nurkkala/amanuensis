import type { ReadName } from "../../shared/investigation";
import type { Inquiry } from "./investigations";

type Mode = Inquiry | "graph" | "evidence";
type Topic = "why" | "next" | "changes" | "gaps" | ReadName;
export type FollowUp = { question: string; topic: Topic; key: string };

export function followTopic(text: string, mode: Mode): Topic | undefined {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/[?.!]+$/, "")
    .replace(/\s+/g, " ")
    .replace(/^(?:and |so |then )?(?:(?:can|could|would) you )?(?:please )?/, "");
  if (
    /^(?:why(?: is that| do you (?:think|say) (?:that|so))?|how do you know|explain (?:that|why)|show (?:me )?(?:the )?(?:evidence|examples|supporting passages)|where did you (?:find|see) that)$/.test(
      q,
    )
  )
    return "why";
  if (
    /^(?:what(?:'s| is) next|what (?:should|can|do) (?:i|we) do(?: (?:next|about (?:it|that)))?|how (?:do|can|should) i (?:address|fix) (?:it|this|that)|what would you suggest)$/.test(
      q,
    )
  )
    return "next";
  if (
    /^(?:what(?:'s| has)? changed(?: since (?:then|i started|my edit))?|did (?:that|it) (?:help|work|fix it)|check again|recheck|compare (?:with )?before and after)$/.test(
      q,
    )
  )
    return "changes";
  if (
    /^(?:what(?:'s| is) (?:still )?(?:missing|left|unresolved)|what (?:still )?needs (?:work|attention)|what remains|show (?:me )?(?:the )?gaps)$/.test(
      q,
    )
  )
    return "gaps";
  if (
    mode === "readiness" &&
    /^(?:what about (?:the )?(?:concept|cognitive) load|how many (?:terms|concepts) (?:are )?(?:still )?(?:waiting|need practice)|is that too much)$/.test(
      q,
    )
  )
    return "checkConceptLoad";
  if (
    (mode === "alignment" || mode === "readiness") &&
    /^(?:what about (?:the )?(?:learning )?outcomes?|which (?:learning )?outcomes? (?:does (?:it|this|that) (?:support|cover|practice)|are covered)|how (?:does|do) (?:it|they) align)$/.test(
      q,
    )
  )
    return "checkOutcomeCoverage";
  if (
    mode === "readiness" &&
    /^(?:where (?:did|have|do) (?:they|students|my students) practi[cs]e[ds]?(?: (?:it|that|this|those|these))?|what about (?:earlier )?practice|have they practi[cs]ed (?:it|that|this))$/.test(
      q,
    )
  )
    return "findEarlierPractice";
  if (
    (mode === "graph" || mode === "readiness") &&
    /^(?:where (?:did|do) i (?:define|introduce|teach) (?:that|it|this|these|those)|where (?:is|was|are|were) (?:it|that|they|those) (?:defined|introduced)|what about definitions?)$/.test(
      q,
    )
  )
    return "findDefinitions";
  if (
    (mode === "graph" || mode === "dependencies") &&
    /^(?:where (?:else )?(?:is (?:it|that|this) used|do i use (?:it|that|this))|what (?:else )?depends on (?:it|that)|which (?:sections|passages) (?:are affected|depend on (?:it|that)))$/.test(
      q,
    )
  )
    return "findAffectedPassages";
  if (
    mode === "evidence" &&
    /^(?:which sources|what (?:sources|evidence) (?:do i have|support (?:it|that|this)))$/.test(q)
  )
    return "checkEvidence";
  return undefined;
}

// Compare occurrences, not sets. Identical sentences can appear more than once.
function difference(items: string[], against: string[]) {
  const counts = new Map<string, number>();
  for (const item of against) counts.set(item, (counts.get(item) ?? 0) + 1);
  return items.filter((item) => {
    const n = counts.get(item) ?? 0;
    if (!n) return true;
    counts.set(item, n - 1);
    return false;
  });
}
export function compareFindings(before: string[], now: string[]) {
  return { removed: difference(before, now), added: difference(now, before) };
}
