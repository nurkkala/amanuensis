import { z } from "zod";
export const title = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\p{C}\p{Zl}\p{Zp}]+$/u)
  .refine(
    (t) => !/(?:https?:|@|learning outcomes?|students? (?:will|can)|able to|SWBAT)/i.test(t),
    "Use short public subject names only.",
  );
export const lesson = z.strictObject({
  lesson: title,
  topics: z.array(title).min(1).max(20),
});
export const unitPlan = z.strictObject({
  lessons: z.array(lesson).min(1).max(30),
});
export const brief = z.strictObject({
  questions: z.array(z.string().max(400)).min(1).max(15),
  sources: z
    .array(
      z.strictObject({
        kind: z.enum(["Paper", "Book", "Article"]),
        title: z.string().max(300),
        url: z
          .string()
          .url()
          .regex(/^https?:\/\//i),
        investigate: z.string().max(400),
      }),
    )
    .min(1)
    .max(15),
});
export const privateUnit = z.strictObject({
  outcomes: z.string().max(30000),
  blocked: z.string().max(8000).optional(),
  lessons: unitPlan.shape.lessons.or(z.tuple([])),
  briefs: z
    .array(
      z.strictObject({
        lesson: title,
        topic: title,
        model: z.string(),
        at: z.number(),
        data: brief,
        notes: z.string().max(10000).optional(),
        verified: z.array(z.number().int().nonnegative()).optional(),
      }),
    )
    .max(500),
});
export type Unit = z.infer<typeof privateUnit>;
export const release = z.strictObject({
  lesson: title,
  topic: title,
  backend: z.string().min(1),
});
export function checkTitles(outcomes: string, headings: string[], blocked = "") {
  const words = (s: string) =>
    s
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  const joined = " " + words(headings.join(" ")).join(" ") + " ";
  for (const token of blocked.split(/\n/)) {
    const forbidden = words(token).join(" ");
    if (forbidden && joined.includes(" " + forbidden + " "))
      throw Error("A private term appears in these headings. Rewrite the public titles.");
  }
  for (const line of outcomes.split(/\n/)) {
    const terms = words(line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ""));
    if (!terms.length) continue;
    for (let i = 0; i < terms.length; i++) {
      const part = terms.slice(i, i + 5);
      if ((part.length === 5 || i === 0) && joined.includes(" " + part.join(" ") + " "))
        throw Error("A heading repeats private wording. Replace it with a generic subject name.");
    }
  }
}
export function publicPrompt(lesson: string, topic: string) {
  return JSON.stringify({ lesson, topic });
}
