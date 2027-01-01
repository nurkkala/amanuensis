import { z } from "zod";

export const reads = [
  "inspectPassage",
  "findDefinitions",
  "findPrerequisites",
  "findEarlierPractice",
  "checkConceptLoad",
  "checkOutcomeCoverage",
  "findAffectedPassages",
  "compareVersions",
  "checkEvidence",
] as const;
export type ReadName = (typeof reads)[number];
const read = z.object({ tool: z.enum(reads), result: z.string().min(1).max(4000) }).strict();
export const investigationRequest = z
  .object({
    question: z.string().trim().min(1).max(1200),
    focus: z.string().max(500),
    limit: z.number().int().min(1).max(reads.length).optional(),
    history: z
      .array(
        z
          .object({
            question: z.string().min(1).max(1200),
            answer: z.string().min(1).max(4000),
          })
          .strict(),
      )
      .max(3)
      .optional(),
    facts: z.array(read).min(1).max(reads.length),
  })
  .strict()
  .refine((p) => !p.limit || p.limit <= p.facts.length, "Invalid read limit")
  .refine((p) => new Set(p.facts.map((f) => f.tool)).size === p.facts.length, "Duplicate investigation tool");
export const investigationReply = z.object({ answer: z.string().trim().min(1), used: z.array(z.enum(reads)) });
export type Packet = z.infer<typeof investigationRequest>;
export type Interpretation = z.infer<typeof investigationReply>;
