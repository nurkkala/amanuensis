import type { NoteTurn } from "../../shared/rewrite.js";

/** The follow-up part of a rewrite request: what was proposed, and what the author wants changed. */
export function followUpPrompt(text: string, asks: string[]): string {
  const now = asks[asks.length - 1];
  const earlier = asks.slice(0, -1);
  return [
    `You have already answered that. Your latest version, which the author may have edited by hand (keep their changes):\n<latest>\n${text}\n</latest>`,
    earlier.length ? `What they have asked for since, already done:\n${earlier.map((a) => `- ${a}`).join("\n")}` : "",
    `Now they ask: ${now}\n\nReply with the whole text again, changed as they ask and otherwise as it is in <latest>.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function elsewherePrompt(document: string, before: string, after: string): string {
  return `The document, with the passage being replaced shown as […]:
<document>
${document}
</document>

The author is replacing this passage:
<before>
${before}
</before>
with this one:
<after>
${after}
</after>

First work out which facts and names differ between <before> and <after>. Then go through <document> for every place that still says it the old way, even in other words or another form ("30 seconds", "a 30-second wait"). Look for: a term, name, number, date or unit that changed; a definition, summary, list or table that repeats what changed; a reference to something that was removed or renamed; a glossary entry that is now missing or wrong.
Give only changes that this rewrite makes necessary, each as the exact words now in <document> and what they become. Wording that was only polished needs no matching change. If nothing else mentions what changed, give an empty list.`;
}

export function noteReplyPrompt(passage: string, quote: string, replacement: string, explanation: string, thread: NoteTurn[]): string {
  return `You left a margin note on this passage:
<passage>
${passage}
</passage>

About the words: "${quote}"
${replacement ? `You suggested instead: "${replacement}"` : "You gave advice, with no replacement wording."}
Your reason: ${explanation}

The conversation since:
${thread.map((t) => `${t.role === "user" ? "Author" : "You"}: ${t.content}`).join("\n")}

Answer the author's last message. If they're right, say so and withdraw the note or change it; if you still think it stands, say why, without repeating yourself. If you change it, the new wording replaces exactly the quoted words, so it must fit the sentence around them.`;
}

export function partsPrompt(instruction: string, parts: { section: string; text: string }[]): string {
  return `The author picked these ${parts.length} passages from the document. There may be other text between them.

${parts.map((p, i) => `<passage n="${i + 1}"${p.section ? ` section=${JSON.stringify(p.section)}` : ""}>\n${p.text}\n</passage>`).join("\n\n")}

Instruction, for each of them: ${instruction}

Give each passage you change by its number, whole, as Markdown. Each one replaces only itself, so don't move text from one to another, and don't add headings or comments of your own. Leave out a passage that needs no change. Keep $math$, [@citations], links and {#labels} intact unless asked to change them.`;
}
