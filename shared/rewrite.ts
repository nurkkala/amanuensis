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
