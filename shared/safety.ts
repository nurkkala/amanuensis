// Shapes shared by the server and the browser for saving, history and trash.

/** Why a version was kept. "named" ones are never thinned out. */
export const VERSION_KINDS = ["auto", "named", "cut", "restore", "mine", "theirs", "outside", "ai", "draft", "replaced"] as const;
export type VersionKind = (typeof VERSION_KINDS)[number];

export interface VersionInfo {
  id: string;
  at: number;
  kind: VersionKind;
  /** The author's name for it, or what Amanuensis was about to do. */
  name: string;
  words: number;
}

export interface LoadedDoc {
  markdown: string;
  /** Hash of the file's contents: send it back as `base` when saving. */
  rev: string;
  /** The last save accepted from each recently active tab. */
  writers: Record<string, number>;
}

export interface SaveRequest {
  markdown: string;
  /** Revision the edit started from; null: the file must not exist; absent: overwrite (the old text is kept in history). */
  base?: string | null;
  /** The tab, and its save number: a tab never conflicts with itself, and late saves are ignored. */
  session?: string;
  seq?: number;
  /** Keep the text being replaced in the history first, as this kind. */
  keep?: VersionKind;
}

export type SaveResult =
  | { ok: true; rev: string; savedAt: number }
  | { ok: false; conflict: true; deleted: boolean; markdown: string; rev: string | null };

export interface TrashItem {
  id: string;
  docId: string;
  title: string;
  words: number;
  deletedAt: number;
}
