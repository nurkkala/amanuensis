import { z } from "zod";
import { hierarchyProblem, type Hierarchy } from "../shared/curriculum.js";
import type { BackendConfig, Settings } from "../shared/schemas.js";

const line = (max: number) => z.string().max(max).regex(/^[^\0\r\n]*$/, "must be a single line");
const webAddress = line(500).refine((s) => {
  if (!s) return true;
  try {
    return /^https?:$/.test(new URL(s).protocol);
  } catch {
    return false;
  }
}, "must be an http or https address");

// Unknown keys are kept: a newer part of the app may have added them.
const Backend = z.looseObject({
  id: z.string().regex(/^[\w.-]{1,64}$/, "must be letters, digits, dots and dashes"),
  kind: z.enum(["ollama", "openai", "claude-cli", "codex-cli", "demo"]),
  label: line(200),
  model: line(300).default(""),
  baseUrl: webAddress.default(""),
  apiKey: line(2000).default(""),
  // Run directly, never through a shell, so it is the program's name or path and nothing else.
  command: line(1000).refine((s) => !s.trim().startsWith("-"), "must be a program, not an option").default(""),
  think: z.boolean().optional(),
});

const SettingsShape = z.looseObject({
  backends: z.array(Backend).min(1).max(50).refine((b) => new Set(b.map((x) => x.id)).size === b.length, "two backends share an id"),
  roles: z.looseObject({ watcher: z.string(), researcher: z.string(), writer: z.string(), figures: z.string().optional() }),
  watch: z.looseObject({ mode: z.enum(["off", "pauses", "active"]), delayMs: z.number().min(200).max(120_000), autoFactCheck: z.boolean() }),
  curriculum: z
    .object({ levels: z.array(z.object({ id: z.string(), name: line(60).transform((s) => s.trim()) })), outcomes: z.string() })
    .optional(),
  search: z.looseObject({ provider: z.enum(["wikipedia", "searxng", "brave", "tavily", "none"]), baseUrl: webAddress.default(""), apiKey: line(2000).default("") }),
});

function check<T>(shape: z.ZodType, value: unknown): T {
  const r = shape.safeParse(value);
  if (r.success) return r.data as T;
  const { path, message } = r.error.issues[0];
  throw new Error(`Those settings can't be used: ${path.join(".") || "settings"} ${message}.`);
}

export function checkSettings(value: unknown): Settings {
  const settings = check<Settings>(SettingsShape, value);
  const problem = settings.curriculum && hierarchyProblem(settings.curriculum);
  if (problem) throw new Error(`Those levels can't be used. ${problem}`);
  return settings;
}

/** The saved levels, if they can still be used. */
export function savedHierarchy(value: unknown): Hierarchy | undefined {
  const r = SettingsShape.shape.curriculum.safeParse(value);
  return r.success && r.data && !hierarchyProblem(r.data) ? r.data : undefined;
}
export const checkBackend = (value: unknown) => check<BackendConfig>(Backend, value);
