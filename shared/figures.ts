// Code blocks that are drawn as figures. The editor, the numbering and the export all ask here;
// to add a language, list it here, register its renderer in src/lib/figures.ts and give it a
// guide in server/prompts/authoring.ts.
export const FIGURE_LANGUAGES = ["mermaid"] as const;
export type FigureLanguage = (typeof FIGURE_LANGUAGES)[number];

export const isFigureLanguage = (language: unknown): language is FigureLanguage => FIGURE_LANGUAGES.includes(language as FigureLanguage);
/** The figure language among a code block's classes, if it has one. */
export const figureLanguage = (classes: readonly string[]): FigureLanguage | null => (classes.find(isFigureLanguage) as FigureLanguage | undefined) ?? null;
