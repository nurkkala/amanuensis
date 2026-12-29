// What the author has already decided about the wording, so that reviews don't go round in circles.
import type { Suggestion } from "../../shared/schemas";

/** A change of Amanuensis's that the author made, with enough of the text round it to find it again. */
export interface Accepted {
  was: string;
  now: string;
  before: string;
  after: string;
}

const AROUND = 24;

/** The change made at `at` in a block's text, where `was` stood. Null when nothing changed. */
export function acceptedChange(old: string, text: string, at: number, was: string): Accepted | null {
  if (at < 0 || old === text || old.slice(at, at + was.length) !== was) return null;
  const now = text.slice(at, Math.max(at, at + was.length + text.length - old.length));
  return { was, now, before: old.slice(Math.max(0, at - AROUND), at), after: old.slice(at + was.length, at + was.length + AROUND) };
}

export const dismissal = (s: Suggestion) => `${s.quote} → ${s.replacement || s.explanation}`;

const wordy = (s: string) => /[\p{L}\p{N}]/u.test(s);

/** Where the accepted wording stands in the text now, if it can be told. */
function findAccepted(text: string, a: Accepted): { from: number; to: number } | null {
  const i = text.indexOf(a.before + a.now + a.after);
  if (i >= 0) return { from: i + a.before.length, to: i + a.before.length + a.now.length };
  // Its surroundings have been edited: only wording long enough to be itself is looked for alone.
  const j = a.now.length >= 12 ? text.indexOf(a.now) : -1;
  return j >= 0 ? { from: j, to: j + a.now.length } : null;
}

/** Would the suggestion undo an accepted change, or rework it as a matter of taste? */
function reopens(s: Suggestion, text: string, a: Accepted): boolean {
  if (s.replacement && wordy(a.now) && s.quote === a.now && s.replacement === a.was) return true;
  const at = text.indexOf(s.quote);
  const original = a.before + a.was + a.after;
  if (at >= 0 && s.replacement && !text.includes(original) && (text.slice(0, at) + s.replacement + text.slice(at + s.quote.length)).includes(original)) return true;
  if (s.severity === "important") return false;
  const place = findAccepted(text, a);
  if (at < 0 || !place) return false;
  const shared = Math.min(place.to, at + s.quote.length) - Math.max(place.from, at);
  if (shared <= 0) return false;
  // A wider rewrite that keeps the accepted wording is about something else.
  return s.replacement ? !wordy(a.now) || !s.replacement.includes(a.now) : shared * 2 >= s.quote.length;
}

function repeats(s: Suggestion, dismissed: string): boolean {
  if (!dismissed.startsWith(`${s.quote} → `)) return false;
  return !s.replacement || s.severity !== "important" || dismissed === dismissal(s);
}

/** Leave out suggestions about what the author has already decided. */
export const unsettled = (list: Suggestion[], text: string, accepted: Accepted[], dismissed: string[]): Suggestion[] =>
  list.filter((s) => !dismissed.some((d) => repeats(s, d)) && !accepted.some((a) => reopens(s, text, a)));

// ------------------------------------------------------------------ second looks

export interface Sentence {
  from: number;
  to: number;
  text: string;
}

const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });

export const sentences = (text: string): Sentence[] =>
  [...segmenter.segment(text)].flatMap(({ segment, index }) => {
    const words = segment.trim();
    return words ? [{ from: index, to: index + segment.trimEnd().length, text: words }] : [];
  });

/** The sentences that haven't been read before, or null when none have: then it's a first look, at everything. */
export function changedSentences(text: string, read: ReadonlySet<string>): Sentence[] | null {
  const all = sentences(text);
  const fresh = all.filter((s) => !read.has(s.text));
  return fresh.length === all.length ? null : fresh;
}

/** Does the quote touch one of these sentences? */
export function touches(text: string, quote: string, list: Sentence[]): boolean {
  for (let i = text.indexOf(quote); i >= 0 && quote; i = text.indexOf(quote, i + 1)) if (list.some((s) => i < s.to && i + quote.length > s.from)) return true;
  return false;
}
