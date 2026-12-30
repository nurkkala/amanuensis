// What goes with a document but isn't part of it: margin notes, chat, research and so on.
// Stored as state.json in the document's sidecar folder. It must never stop a document opening.
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "./fs-safe.js";

export const MAX_STATE = 4_000_000;

export function readState(sidecar: string): Record<string, unknown> | null {
  const file = path.join(sidecar, "state.json");
  if (!existsSync(file)) return null;
  try {
    const state = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (state && typeof state === "object" && !Array.isArray(state)) return state as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  try {
    renameSync(file, path.join(sidecar, "state.corrupt.json"));
  } catch {
    /* leave it */
  }
  return null;
}

export function writeState(sidecar: string, state: unknown, name = "state.json") {
  if (!state || typeof state !== "object" || Array.isArray(state)) throw new Error("Invalid document state");
  const text = JSON.stringify(state);
  if (text.length > MAX_STATE) throw new Error("The document's notes and chat are too large to store.");
  mkdirSync(sidecar, { recursive: true });
  writeFileAtomic(path.join(sidecar, name), text);
}
