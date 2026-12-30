// Local comparison against text the author chose to check. No external index.
export function commonPhrases(excerpt: string, draft: string, width = 8) {
  const words = (s: string) =>
    s
      .normalize("NFKC")
      .toLocaleLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  const source = words(excerpt),
    target = words(draft);
  const phrases = new Set<string>();
  for (let i = 0; i + width <= source.length; i++) phrases.add(source.slice(i, i + width).join(" "));
  const hits: string[] = [];
  let start = -1,
    stop = 0;
  for (let i = 0; i + width <= target.length; i++) {
    if (!phrases.has(target.slice(i, i + width).join(" "))) continue;
    if (start === -1) start = i;
    else if (i >= stop) {
      hits.push(target.slice(start, stop).join(" "));
      if (hits.length === 20) return hits;
      start = i;
    }
    stop = i + width;
  }
  if (start !== -1) hits.push(target.slice(start, stop).join(" "));
  return hits;
}
