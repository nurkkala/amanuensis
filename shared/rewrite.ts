// Following a rewrite through: matching changes elsewhere, and talking a margin note over.
import { z } from "zod";

export const ElsewhereSchema = z.object({
  edits: z.array(
    z.object({
      old: z.string().describe("The words to change, copied character for character from one paragraph of the document, with enough words around them that they occur only once."),
      new: z.string().describe("What those words become. Empty string to delete them."),
      why: z.string().describe("Why the rewrite makes this change necessary, in a few words."),
    }),
  ),
});
export type ElsewhereEdit = z.infer<typeof ElsewhereSchema>["edits"][number];

export const NoteReplySchema = z.object({
  reply: z.string().describe("Your answer to the author, in one to four plain sentences."),
  outcome: z.enum(["keep", "change", "withdraw"]).describe("keep: the suggestion stands as it is. change: you now suggest different wording. withdraw: the author is right and the suggestion should go."),
  replacement: z.string().describe("Only for change: the new wording for the quoted words. Otherwise an empty string."),
});
export type NoteReply = z.infer<typeof NoteReplySchema>;

export interface NoteTurn {
  role: "user" | "assistant";
  content: string;
}

/** Several paragraphs that needn't be neighbors, rewritten together. */
export const PartsSchema = z.object({
  parts: z.array(
    z.object({
      n: z.number().int().describe("The number of the passage this replaces."),
      text: z.string().describe("The whole passage in its new form, as Markdown. Double every backslash, as JSON requires."),
    }),
  ),
});
export type RewrittenPart = z.infer<typeof PartsSchema>["parts"][number];

/** Undo what JSON makes of LaTeX whose backslashes weren't doubled: \frac, \beta, \theta, \rho. */
export const mendLatex = (s: string) => s.replace(/\f/g, "\\f").replace(/[\b]/g, "\\b").replace(/\t(?=[a-z]{2})/g, "\\t").replace(/\r(?=[a-z])/g, "\\r");
