import type { Course, Step } from "./course";
import type { Book } from "./production";
export function demand(model: Course) {
  const seen = new Set<string>();
  const depths = new Map<string, number>();
  let previous = 0;
  return model.steps.map((step) => {
    const terms = [...new Set([...step.requires, ...step.mentions])];
    const newTerms = [...terms.filter((t) => !seen.has(t)), ...[...step.defines.keys()].filter((t) => !seen.has(t))];
    const depth = Math.max(0, ...step.requires.map((t) => (depths.get(t) ?? 0) + 1));
    const words = step.text.split(/\s+/).filter(Boolean).length;
    const density = Math.round((100 * newTerms.length) / Math.max(words, 25));
    const score = depth + density;
    const spike = score - previous >= 5;
    if (words) previous = score;
    for (const t of step.defines.keys()) {
      seen.add(t);
      depths.set(t, depth);
    }
    return { step, newTerms, density, depth, spike, score };
  });
}
export function partFor(book: Book, step: Step) {
  return book.parts[step.heading + (book.parts[0]?.depth ? 0 : 1)];
}
export function confirmTerm(book: Book, step: Step, term: string) {
  const part = partFor(book, step);
  if (!part || !step.mentions.includes(term)) throw Error("Choose an inferred term in this manuscript.");
  return book.wrap(book.parts.map((p) => (p === part ? p.text.trimEnd() + "\n\nRequires: " + term + "\n\n" : p.text)).join(""));
}
