import { parse } from "yaml";
import { z } from "zod";
import { marked } from "marked";
import { strToU8, zipSync } from "fflate";
import { quantities } from "../../shared/quantities";
export function pack(files: Record<string, Uint8Array>) {
  return new Blob([new Uint8Array(zipSync(files))], { type: "application/zip" });
}
const fileName = (lang = "") => /\bfile=([\w-]+\.[\w-]+)$/.exec(lang)?.[1];
/** The code fences that become starter files, as written. */
export const starterFences = (text: string) =>
  marked.lexer(text).flatMap((t) => (t.type === "code" && fileName(t.lang) ? [t.raw] : []));
export function starters(text: string) {
  const files: Record<string, Uint8Array> = {};
  for (const t of marked.lexer(text)) {
    if (t.type !== "code") continue;
    const name = fileName(t.lang);
    if (!name) continue;
    if (Object.hasOwn(files, name)) throw Error("Repeated file name " + name);
    files[name] = strToU8(t.text + "\n");
  }
  if (!Object.keys(files).length) throw Error("Add a filename to each starter fence, for example javascript file=starter.js");
  return pack(files);
}
const row = z.strictObject({
  outcome: z.string().min(1),
  difficulty: z.enum(["introductory", "intermediate", "advanced"]),
  question: z.string().min(1),
  choices: z.array(z.string()).min(2).max(8),
  correct: z.number().int().positive(),
  variants: z
    .array(z.record(z.string(), z.union([z.string(), z.number()])))
    .min(1)
    .max(25)
    .optional(),
});
export function bank(yaml: string) {
  return z
    .array(row)
    .min(1)
    .max(100)
    .parse(parse(yaml, { maxAliasCount: 0 }))
    .flatMap((r) =>
      (r.variants ?? [{}]).map((vars) => {
        const q = quantities(vars);
        const choices = r.choices.map((c) => q.expand(c).trim());
        if (!choices.every(Boolean) || new Set(choices).size < choices.length || r.correct > choices.length)
          throw Error("Check distinct choices and the correct answer index.");
        return { ...r, question: q.expand(r.question), choices };
      }),
    );
}
const xml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
export function qti(rows: ReturnType<typeof bank>) {
  const files: Record<string, Uint8Array> = {};
  const refs = rows
    .map((r, i) => {
      const id = "item" + i;
      const body = r.choices.map((v, j) => '<simpleChoice identifier="c' + (j + 1) + '">' + xml(v) + "</simpleChoice>").join("");
      files[id + ".xml"] = strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><assessmentItem xmlns="http://www.imsglobal.org/xsd/imsqti_v2p1" identifier="${id}" title="${xml(r.outcome)} · ${r.difficulty}" adaptive="false" timeDependent="false"><responseDeclaration identifier="RESPONSE" cardinality="single" baseType="identifier"><correctResponse><value>c${r.correct}</value></correctResponse></responseDeclaration><outcomeDeclaration identifier="SCORE" cardinality="single" baseType="float"/><itemBody><choiceInteraction responseIdentifier="RESPONSE" shuffle="true" maxChoices="1"><prompt>${xml(r.question)}</prompt>${body}</choiceInteraction></itemBody><responseProcessing template="http://www.imsglobal.org/question/qti_v2p1/rptemplates/match_correct"/></assessmentItem>`,
      );
      return `<resource identifier="${id}" type="imsqti_item_xmlv2p1" href="${id}.xml"><file href="${id}.xml"/></resource>`;
    })
    .join("");
  files["imsmanifest.xml"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?><manifest xmlns="http://www.imsglobal.org/xsd/imscp_v1p1" identifier="bank"><organizations/><resources>${refs}</resources></manifest>`,
  );
  return pack(files);
}
