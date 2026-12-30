import { z } from "zod";
export const scopes = z.enum(["Document", "Project", "Global"]);
export type Scope = z.infer<typeof scopes>;
export const entry = z.object({
  id: z.string().min(1).max(100),
  kind: z.enum([
    "Rule",
    "Material",
    "Profile",
    "Attempt",
    "Debate",
    "Plan",
    "Experiment",
    "Edition",
    "Layout",
    "Private unit",
    "Code",
    "Bank",
  ]),
  name: z.string().trim().min(1).max(300),
  body: z.string().max(1500000),
  source: z.string().optional(),
  stamp: z.string().optional(),
  attempts: z.array(z.object({ profile: z.string(), answer: z.string(), at: z.number() })).optional(),
  disabled: z.boolean().optional(),
  at: z.number(),
});
export type Entry = z.infer<typeof entry>;
export const journal = z.array(entry).max(1000);
export type Journal = { rev: string | null; items: Entry[] };
export type Records = Partial<Record<Scope, Journal>>;
export const saveEntry = z.object({ scope: scopes, rev: z.string().nullable(), item: entry, remove: z.boolean().optional() });
export const planSchema = z.object({
  summary: z.string(),
  edits: z.array(z.object({ index: z.number(), reason: z.string(), replacement: z.string() })),
});
export type Plan = z.infer<typeof planSchema>;
export const claimSchema = z.object({
  pairs:z.array(z.object({first:z.number().int(),second:z.number().int(),left:z.string(),right:z.string(),reason:z.string()}))
});
export const generation = z.object({
  operation: z.enum(["plan", "draft", "attempt", "debate", "claims"]),
  backend: z.string().optional(),
  instruction: z.string().min(1).max(30000),
  source: z.string().max(800000),
});
