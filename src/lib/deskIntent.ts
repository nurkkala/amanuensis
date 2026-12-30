// Only route clear requests locally. A question about a possible change
// should remain a conversation. In particular, never infer a wider scope.
export function deskIntent(text: string) {
  const ask = text.trim().replace(/^(?:(?:could|would|can) you\s+)?(?:please\s+)?/i, "");
  if (
    /^(rewrite|reword|revise|rephrase|clarify|condense|shorten|combine|merge|simplify|improve|tighten|remove|edit|polish|fix|trim|cut)\b/i.test(
      ask,
    )
  )
    return "revise";
  if (/^(draft|write|compose|generate|create|add)\b/i.test(ask)) return "draft";
  if (/^(show (me )?)?(the )?course overview\b/i.test(ask)) return "overview";
  if (
    /^(?:(?:show|find|check) (?:me )?(?:the )?)?(?:sources|evidence|citations|references) (?:here|for this)|^what supports this/i.test(
      ask,
    )
  )
    return "evidence";
  if (
    /^(trace|map|graph|visuali[sz]e|where (?:do|is|are|did|have|does)\b.*\b(?:defin\w*|introduc\w*|use[ds]?|appear\w*|mention\w*|discuss\w*|occur\w*)|what depends on|show (me )?.*(dependencies|connections|graph))\b/i.test(
      ask,
    )
  )
    return "graph";
  return "ask";
}

export function findTerm(text: string, terms: string[]) {
  const clean = (s: string) =>
    " " +
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}-]+/gu, " ")
      .trim() +
    " ";
  const query = clean(text);
  return terms
    .filter(
      (t) =>
        query.includes(clean(t)) ||
        query.includes(clean(t + "s")) ||
        (t.endsWith("y") && query.includes(clean(t.slice(0, -1) + "ies"))),
    )
    .sort((a, b) => b.length - a.length)[0];
}

// Show the named target before sending. If it's missing the send button
// stays disabled until the author chooses an available passage.
export function namedScope(text: string) {
  const match = text.match(
    /\b(?:this|the current|the whole|the entire) (selection|paragraph|section|topic|lesson|unit|manuscript|document)\b/i,
  );
  if (!match) return "";
  const scope = match[1].toLowerCase();
  if (scope === "manuscript") return "Document";
  if (scope === "topic") return "Section";
  return scope[0].toUpperCase() + scope.slice(1);
}
