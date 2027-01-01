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
const read = z.object({ tool: z.enum(reads), result: z.string().min(1).max(4000) });
export const investigationRequest = z
  .object({
    question: z.string().trim().min(1).max(1200),
    focus: z.string().max(500),
    facts: z.array(read).min(1).max(reads.length),
  })
  .strict()
  .refine((p) => new Set(p.facts.map((f) => f.tool)).size === p.facts.length, "Duplicate investigation tool");
export const investigationReply = z.object({ answer: z.string().trim().min(1), used: z.array(z.enum(reads)) });
export type Packet = z.infer<typeof investigationRequest>;
export type Interpretation = z.infer<typeof investigationReply>;
