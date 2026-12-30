import { z } from "zod";
import { DocStyleSchema } from "./checks.js";
export const reviewers = {
  "Technical expert": "Check accuracy, depth and internal consistency.",
  Skeptic: "Find unsupported premises and give counterexamples.",
  Statistician: "Check numerical reasoning, experimental design and uncertainty.",
  Educator: "Check progression, prerequisites and worked examples.",
  "Copy editor": "Check clarity, consistency and grammar.",
  Accessibility: "Check readability, descriptive links and figure descriptions.",
  Peer: "Assess publication readiness and anticipate objections.",
  Novice: "Speak as a first-time reader. Ask specific questions about assumed knowledge in the issue field.",
  "Reverse outline":
    "For each paragraph in order, give its opening words as section, its actual rhetorical function as issue and how well it matches the intended outline as suggestion.",
};
const name = z.string().trim().min(1).max(100);
const key = z.string().regex(/^[\w-]{1,120}$/);
export const stages = ["Teaching", "Practice", "Formative", "Summative"] as const;
export type Stage = (typeof stages)[number];
const linkSchema = z.object({
  lessonId:z.string().max(500).optional(),sectionId:z.string().max(500).optional(),
  outcome: z.string().max(4000),
  owner: key,
  lesson: z.string().max(1000),
  audience: z.string().max(4000),
  stage: z.enum(stages),
  source: key,
  section: z.string().max(1500),
  stamp: key,
  order: z.number(),
  sourceOrder: z.number(),
});
export type OutcomeLink = z.infer<typeof linkSchema>;
const links = z.array(linkSchema).max(3000);
const chapterSchema = z.object({ id: key, order: z.number(), markdown: z.string(), links });
export const checkpointSchema = z.object({ at: z.number(), chapters: z.array(chapterSchema) });
export type CourseChapter = z.infer<typeof chapterSchema>;
export const actionSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list") }),
  z.object({ op: z.literal("inspect") }),
  z.object({ op: z.literal("checkpoint"), base: key.nullable(), version: key }),
  z.object({ op: z.literal("coverage"), rev: key.nullable(), links }),
  z.object({ op: z.literal("branch"), name, base: z.string(), text: z.string(), rev: z.string().nullable() }),
  z.object({ op: z.literal("join"), project: name.or(z.literal("")), order: z.int().min(0).max(9999) }),
  z.object({ op: z.literal("import"), member: key, file: z.string().regex(/^[a-f0-9]{12}$/) }),
  z.object({ op: z.literal("archive"), file: z.string().regex(/^state-conflict-[a-z0-9]{1,32}\.json$/), rev: key }),
]);
export const deskSchema = z.object({
  links,
  coverageRev: key.nullable(),
  savedText: z.string().optional(),
  checkpoint: checkpointSchema.nullable().optional(),
  checkpointRev: key.nullable().optional(),
  courseVersion: key.optional(),
  branches: z.array(z.object({ name, base: z.string(), text: z.string(), rev: key })),
  conflicts: z.array(z.object({ file: z.string(), rev: key, state: z.unknown() })),
  project: z.string(),
  order: z.number(),
  style: DocStyleSchema,
  members: z.array(
    z.object({
      id: key,
      title: z.string(),
      order: z.number(),
      markdown: z.string(),
      links,
      style: DocStyleSchema,
      files: z.array(z.object({ id: key, title: z.string(), name: z.string() })),
    }),
  ),
});
export type Desk = z.infer<typeof deskSchema>;
