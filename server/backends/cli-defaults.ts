// What the command-line tools say about their models: which there are, and which one each uses by itself.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const read = (file: string) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};
const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 100) : undefined);

export function claudeModelIn(settings: string): string | undefined {
  try {
    return clean((JSON.parse(settings) as { model?: unknown }).model);
  } catch {
    return undefined;
  }
}

/** The top-level `model` of a config.toml. Not known when a profile is in use, since that may name another. */
export function codexModelIn(toml: string): string | undefined {
  const top = toml.split(/^\s*\[/m)[0];
  if (/^\s*profile\s*=/m.test(top)) return undefined;
  const m = /^\s*model\s*=\s*(?:"([^"\n]*)"|'([^'\n]*)')/m.exec(top);
  return clean(m?.[1] ?? m?.[2]);
}

/** Claude Code can't list its models, but it takes these names for the latest of each. */
export const CLAUDE_MODELS: Record<string, string> = {
  fable: "The latest Fable model. Your plan decides whether you can use it.",
  opus: "The latest Opus model. Your plan decides whether you can use it.",
  sonnet: "The latest Sonnet model.",
  haiku: "The latest Haiku model, the fastest.",
};

/** The catalog Codex keeps, without the models it hides from its own menu. */
export function codexModelsIn(cache: string): { models: string[]; about: Record<string, string> } {
  try {
    const list = (JSON.parse(cache) as { models?: unknown }).models;
    const shown = (Array.isArray(list) ? list : []).filter((m) => clean(m?.slug) && m.visibility === "list").sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999));
    return { models: shown.map((m) => clean(m.slug)!), about: Object.fromEntries(shown.flatMap((m) => (typeof m.description === "string" ? [[clean(m.slug)!, m.description.slice(0, 200)]] : []))) };
  } catch {
    return { models: [], about: {} };
  }
}

const codexHome = () => process.env.CODEX_HOME ?? path.join(homedir(), ".codex");
export const codexModels = () => codexModelsIn(read(path.join(codexHome(), "models_cache.json")));
export const claudeDefault = () => clean(process.env.ANTHROPIC_MODEL) ?? claudeModelIn(read(path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), ".claude"), "settings.json")));
export const codexDefault = () => codexModelIn(read(path.join(codexHome(), "config.toml")));
