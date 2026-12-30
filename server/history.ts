// Earlier versions of a document, kept as plain Markdown files in its sidecar folder:
// history/<time>-<kind>.md, with the name of a named version beside it in a .json file.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { VERSION_KINDS, type VersionInfo, type VersionKind } from "../shared/safety.js";
import { writeFileAtomic } from "./fs-safe.js";

import { frontMatterFence } from "../shared/frontmatter.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** While editing, keep a version at most this often. */
export const SPACING = 10 * MIN;
const MAX_VERSIONS = 600;

export function countWords(markdown: string): number {
  return markdown.slice(frontMatterFence(markdown)?.[0].length ?? 0)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;
}

const VERSION = /^(\d{13})-([a-z]+)$/;

export interface Entry {
  id: string;
  at: number;
  kind: VersionKind;
}

function parseId(id: string): Entry | null {
  const m = id.match(VERSION);
  if (!m || !VERSION_KINDS.includes(m[2] as VersionKind)) return null;
  return { id, at: Number(m[1]), kind: m[2] as VersionKind };
}

const folder = (sidecar: string) => path.join(sidecar, "history");

/** Every version, newest first. */
function entries(sidecar: string): Entry[] {
  const dir = folder(sidecar);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .flatMap((f) => (f.endsWith(".md") ? (parseId(f.slice(0, -3)) ?? []) : []))
    .sort((a, b) => b.at - a.at);
}

export function listVersions(sidecar: string): VersionInfo[] {
  return entries(sidecar).flatMap((e) => {
    try {
      return [{ ...e, name: nameOf(sidecar, e.id), words: countWords(readVersion(sidecar, e.id)) }];
    } catch {
      return []; // unreadable: leave it out rather than fail the whole list
    }
  });
}

function nameOf(sidecar: string, id: string): string {
  try {
    const { name } = JSON.parse(readFileSync(path.join(folder(sidecar), `${id}.json`), "utf8")) as { name?: unknown };
    return typeof name === "string" ? name : "";
  } catch {
    return "";
  }
}

export function readVersion(sidecar: string, id: string): string {
  if (!parseId(id)) throw new Error("Invalid version id");
  return readFileSync(path.join(folder(sidecar), `${id}.md`), "utf8");
}

/** Keep a version. Unless it's named, text identical to the newest version isn't kept twice. */
export function snapshot(sidecar: string, markdown: string, kind: VersionKind, name = "", now = Date.now()): string {
  const all = entries(sidecar);
  if (kind !== "named" && all[0] && readVersion(sidecar, all[0].id) === markdown) return all[0].id;
  const dir = folder(sidecar);
  mkdirSync(dir, { recursive: true });
  const at = Math.max(now, (all[0]?.at ?? 0) + 1); // unique, and in the order they were made
  const id = `${at}-${kind}`;
  if (name) writeFileAtomic(path.join(dir, `${id}.json`), JSON.stringify({ name: name.slice(0, 200) }));
  writeFileAtomic(path.join(dir, `${id}.md`), markdown);
  for (const old of toThin([{ id, at, kind }, ...all], now)) {
    rmSync(path.join(dir, `${old}.md`), { force: true });
    rmSync(path.join(dir, `${old}.json`), { force: true });
  }
  return id;
}

/** Called with the text a save is about to replace: keeps it now and then, and before big cuts. */
export function snapshotBeforeSave(sidecar: string, current: string, next: string, now = Date.now()) {
  const words = countWords(current);
  if (!words) return;
  const cut = words - countWords(next);
  if (cut >= 50 && cut > words * 0.25) return void snapshot(sidecar, current, "cut", "", now);
  const newest = entries(sidecar)[0];
  if (!newest || now - newest.at >= SPACING) snapshot(sidecar, current, "auto", "", now);
}

/**
 * Which versions to let go: named ones stay for good. Of the rest, everything from the last
 * day stays, then one an hour for a week, one a day for two months, and one a week after
 * that. Versions kept before a risky change last a month before they're thinned like others.
 */
export function toThin(all: Entry[], now: number): string[] {
  const seen = new Set<string>();
  const drop: string[] = [];
  let kept = 0;
  for (const e of [...all].sort((a, b) => b.at - a.at)) {
    if (e.kind === "named") continue;
    const age = now - e.at;
    const step = age < DAY || (e.kind !== "auto" && age < 30 * DAY) ? 0 : age < 7 * DAY ? HOUR : age < 60 * DAY ? DAY : 7 * DAY;
    const slot = step ? `${step}:${Math.floor(e.at / step)}` : e.id;
    if (seen.has(slot) || kept >= MAX_VERSIONS) drop.push(e.id);
    else {
      seen.add(slot);
      kept++;
    }
  }
  return drop;
}
