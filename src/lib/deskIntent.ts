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
  if (
    /^(?:(?:show|open)(?: me)? )?(?:the )?(?:course overview|learning outcomes)(?: for this lesson)?[.?!]?$/i.test(
      ask,
    )
  )
    return "overview";
  if (
    /^(?:(?:show|find|check) (?:me )?(?:the )?)?(?:sources|evidence|citations|references) (?:here|for this)|^what supports this/i.test(
      ask,
    )
  )
    return "evidence";
  if (
    /^(trace|map|graph|visuali[sz]e|which (?:passages|sections|lessons|topics) (?:define|introduce|use|mention|discuss)|where (?:do|is|are|did|have|does|was|were)\b.*\b(?:defin\w*|introduc\w*|use[ds]?|appear\w*|mention\w*|discuss\w*|occur\w*)|what depends on|show (me )?.*(dependencies|connections|graph))\b/i.test(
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
  if (
    /^(?:please )?(?:review|critique|assess|evaluate|give (?:me )?(?:a )?(?:review of|feedback on)) (?:my|the|this) (?:whole |entire )(?:manuscript|document|course|book)\b/i.test(
      text.trim(),
    )
  )
    return "Document";
  const match = text.match(
    /\b(?:this|the current|the whole|the entire) (selection|paragraph|section|topic|lesson|unit|manuscript|document)\b/i,
  );
  if (!match) return "";
  const scope = match[1].toLowerCase();
  if (scope === "manuscript") return "Document";
  if (scope === "topic") return "Section";
  return scope[0].toUpperCase() + scope.slice(1);
}

// A follow-up may request a preview. It never grants permission to apply one.
export function editorialRequest(text: string) {
  const ask = text
    .trim()
    .replace(/^(?:(?:actually|yes|okay|ok|great)[,!. ]+)*(?:(?:can|could|would) you )?(?:please )?/i, "");
  const pair = ask.match(/^(?:combine|merge|join)\b.*?\b(lessons|paragraphs|sections)\b/i);
  if (pair) return { kind: "combine" as const, unit: pair[1].toLowerCase() };
  if (
    /^(?:(?:do|try|apply|implement|make|use|go with) (?:it|that|those|this|what you (?:just )?(?:said|suggested|recommended)|(?:your|the) (?:first |second |third |last |\d+(?:st|nd|rd|th) )?(?:suggestion|recommendation|change|edit|idea|option)s?)|make (?:it|that) (?:shorter|clearer|simpler|longer|more |less ))\b/i.test(
      ask,
    )
  )
    return { kind: "follow" as const };
  return { kind: deskIntent(ask) } as const;
}

// Only explicit navigation opens a tool. Questions about workflows stay in chat.
export function localTask(text: string) {
  const query = text
    .trim()
    .toLowerCase()
    .replace(/^(?:please )?(?:(?:show|open|view|check|trace|map|graph|visualize)(?: me)? (?:the |my )?)?/, "")
    .replace(/[.?!]+$/, "");
  if (/^(?:replay(?: (?:passage |lesson )?history)?|manuscript time travel|time travel)$/.test(query))
    return "Replay";
  if (/^(?:contradictions?|contradiction detection|find contradictions|conflicting claims)$/.test(query))
    return "Contradictions";
  if (/^(?:experiments|live calculations|living computational documents?)$/.test(query)) return "Experiments";
  if (/^(?:evidence propagation|table changes|changed numbers)$/.test(query)) return "Changes";
  if (/^(?:(?:editorial )?round ?table|debate)$/.test(query)) return "Debate";
  if (/^(?:concept load|(?:cognitive load ?)?heat ?map|cognitive load)$/.test(query)) return "Concept load";
  if (/^(?:assessment quality(?: analysis)?|assess this assessment)$/.test(query)) return "Assessment quality";
  if (
    /^(?:(?:simulate|try|attempt) (?:a |this |the )?(?:lab|exercise)|(?:adversarial )?student simulation)$/.test(
      query,
    )
  )
    return "Try a lab";
  if (/^(?:curriculum debugger|debug (?:the |my )?(?:course|curriculum))$/.test(query)) return "Debug";
  if (/^(?:canvas|what[- ]if(?: curriculum)? planning|lesson sequence)$/.test(query)) return "Canvas";
  if (
    /^(?:assessment coverage|assessment links|unassessed (?:learning )?outcomes|which (?:learning )?outcomes (?:are (?:not |un)assessed|have no evidence)|what does this assessment (?:cover|assess))$/.test(
      query,
    )
  )
    return "coverage";
  if (
    /^(?:learning pathway|reading order|prerequisite(?:s| sequence| path)|learning path)(?: for this (?:lesson|section|assessment))?$/.test(
      query,
    )
  )
    return "path";
  if (
    /^(?:change impact|change propagation|changes since (?:the |my )?(?:last )?checkpoint|what changed since (?:the |my )?(?:last )?checkpoint)$/.test(
      query,
    )
  )
    return "impact";
  if (/^(?:behind the scenes|model activity|llm activity)$/.test(query)) return "scenes";
  if (/^(?:export manuscript|export|publish|publishing options)$/.test(query)) return "export";
  if (/^(?:preflight|publication checks)$/.test(query)) return "preflight";
  if (
    /^(?:teaching materials|materials|coordinated revisions|editorial memory|editorial preferences|editions|learning outcome alignment)$/.test(
      query,
    )
  )
    return query.includes("materials")
      ? "Materials"
      : query.includes("revisions")
        ? "Revisions"
        : query.includes("editorial")
          ? "Memory"
          : query.includes("alignment")
            ? "Outcomes"
            : "Editions";
  return undefined;
}

// A plan is prepared locally. The author reviews the destination, model and scope before generating.
export function coordinated(text: string) {
  const ask = text.trim().replace(/^(?:(?:can|would|could) you )?(?:please )?/i, "");
  return (
    /^(?:move|relocate|redistribute|reorder|split|transfer|consolidate)\b.*\b(?:chapter|section|topic|lesson|unit|appendix|paragraph)s?\b/i.test(
      ask,
    ) ||
    /^(?:revise|rewrite|update|change|replace|rename|edit|fix|align|move|consolidate|combine)\b.*\b(?:throughout|across|everywhere|affected|dependent|downstream|all (?:the )?(?:examples|exercises|lessons|chapters|assessments|references))\b/i.test(
      ask,
    )
  );
}
