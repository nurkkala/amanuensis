// API list prices, for showing what subscription work would have cost. Claude Code reports its own cost, so only
// Codex's models are here: standard tier, prompts up to 272,000 tokens, in dollars per million tokens.
// From https://developers.openai.com/api/docs/pricing on 2026-12-29. A model that isn't listed is shown as having no known price.
const PRICES: Record<string, { input: number; cached: number; output: number }> = {
  "gpt-6.3-astra": { input: 8, cached: 0.4, output: 40 },
  "gpt-6.2-astra": { input: 8, cached: 0.4, output: 40 },
  "gpt-6.2-sol": { input: 2, cached: 0.1, output: 10 },
  "gpt-6.1-terra": { input: 1, cached: 0.05, output: 5 },
  "gpt-6.1-sol": { input: 2, cached: 0.1, output: 10 },
  "gpt-6-astra": { input: 10, cached: 1, output: 50 },
  "gpt-6-sol": { input: 2, cached: 0.2, output: 10 },
  "gpt-6-luna": { input: 0.1, cached: 0.01, output: 0.5 },
  "gpt-5.6-luna": { input: 0.2, cached: 0.02, output: 1.2 },
};
export const PRICED_TO = 272_000;

/** In dollars, or undefined when the price isn't known. `input` includes what was read from the cache. */
export function priceOf(model: string, u: { input: number; output: number; cached: number }): number | undefined {
  const p = Object.hasOwn(PRICES, model) ? PRICES[model] : undefined;
  if (!p || u.input > PRICED_TO) return undefined;
  return (Math.max(0, u.input - u.cached) * p.input + u.cached * p.cached + u.output * p.output) / 1e6;
}
