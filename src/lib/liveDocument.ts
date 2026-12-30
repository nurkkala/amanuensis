import { readFrontMatter, writeFrontMatter } from "./frontmatter";
import { computeDocument } from "../../shared/quantities";

export function liveDocument(markdown: string, variables: unknown) {
  const { source, body } = readFrontMatter(markdown);
  if (source.error) throw Error(source.error);
  const next = writeFrontMatter(source, new Map([["variables", variables]]), body);
  const raw = readFrontMatter(next).body.split("\n");
  const expanded = readFrontMatter(computeDocument(next)).body.split("\n");
  let section = "Opening";
  const uses = expanded.flatMap((line, i) => {
    if (/^#{1,6} /.test(line)) section = line.replace(/^#+ /, "").replace(/\s*\{[^}]*\}$/, "");
    return raw[i] === line ? [] : [{ section, line, template: raw[i] }];
  });
  return { next, uses };
}
