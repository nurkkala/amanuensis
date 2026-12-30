// Keep the original offsets, including CRLF, so export can reuse the exact file prefix.
const fence = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?\r?\n)??((?:---|\.\.\.)[ \t]*(?:\r?\n|$))/;

export function frontMatterFence(markdown: string) {
  const match = fence.exec(markdown);
  // A blank line after the opening rule starts prose.
  return match && !/^[ \t]*\r?\n/.test(match[2] ?? "") ? match : null;
}
