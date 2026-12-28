// Local servers have a fixed amount of room for the prompt and the answer. Ollama drops the
// start of a prompt that's too long without saying so, and then answers from what's left.

/** Roughly how many tokens a text takes. Prose runs at 4 to 5 characters a token, code and tables nearer 3. */
export const roughTokens = (text: string) => Math.ceil(text.length / 4);

/** Room kept for the answer. */
const ANSWER = 2000;

/** Refuse a request that won't fit, saying what to do about it. */
export function assertFits(parts: string[], limit: number | null, model: string, advice: string) {
  if (!limit) return;
  const need = parts.reduce((n, p) => n + roughTokens(p), 0);
  const round = (n: number) => (Math.round(n / 1000) || 1).toLocaleString("en-US") + ",000";
  if (need + Math.min(ANSWER, limit / 4) > limit) throw new Error(`This is too long for ${model || "the local model"}: about ${round(need)} tokens, and it has room for ${round(limit)}. ${advice}`);
}
