import { existsSync, readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "./fs-safe.js";
import { createHash } from "node:crypto";

type Entry = { id: string; name: string; key: string };
export function identityKey(stat: { dev: bigint; ino: bigint; birthtimeNs: bigint; nlink: bigint }) {
  return stat.birthtimeNs > 0n && stat.nlink === 1n ? [stat.dev, stat.ino, stat.birthtimeNs].join(":") : "";
}
function idFor(name: string) {
  const stem = name.slice(0, -3);
  if (/^[\w-]{1,120}$/.test(stem) && !stem.startsWith("_external_")) return stem;
  return alias(name);
}
function alias(name: string) {
  return "_external_" + createHash("sha256").update(name).digest("hex");
}
// An atomic editor save changes inode but keeps the name. A rename changes
// name but preserves the filesystem identity. Prefer the latter on collisions.
export class Identities {
  private readonly file: string;
  private records = new Map<string, Entry>();
  private raw = "";
  private readOnly = false;
  constructor(dir: string) {
    this.file = path.join(dir, ".amanuensis", "identities.json");
    if (existsSync(this.file)) {
      try {
        this.raw = readFileSync(this.file, "utf8");
        for (const e of JSON.parse(this.raw) as Entry[]) {
          if (
            typeof e.name !== "string" ||
            e.name.startsWith(".") ||
            path.basename(e.name) !== e.name ||
            !e.name.endsWith(".md") ||
            !/^[\w-]{1,120}$/.test(e.id)
          )
            throw Error("Invalid document identity");
          this.records.set(e.id, e);
        }
      } catch {
        // Leave the malformed manifest available for manual recovery.
        this.records.clear();
        this.readOnly = true;
      }
    }
  }
  get(id: string) {
    return this.records.get(id)?.name;
  }
  update(id: string, name: string, key: string) {
    this.records.set(id, { id, name, key });
    this.persist();
  }
  delete(id: string) {
    this.records.delete(id);
    this.persist();
  }
  private persist() {
    const text = JSON.stringify([...this.records.values()]);
    if (this.readOnly || text === this.raw) return;
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      writeFileAtomic(this.file, text);
      this.raw = text;
    } catch {
      /* Read-only directories can still be browsed. */
    }
  }
  scan(files: { name: string; key: string }[]) {
    const prior = [...this.records.values()];
    const byKey = new Map(prior.filter((e) => e.key).map((e) => [e.key, e.id]));
    const byName = new Map(prior.map((e) => [e.name, e.id]));
    const next = new Map<string, Entry>(),
      assigned = new Map<string, string>();
    const add = (id: string, f: { name: string; key: string }) => {
      next.set(id, { id, ...f });
      assigned.set(f.name, id);
    };
    for (const f of files) {
      const id = byKey.get(f.key);
      if (id && !next.has(id)) add(id, f);
    }
    for (const f of files) {
      const id = byName.get(f.name);
      if (id && !assigned.has(f.name) && !next.has(id)) add(id, f);
    }
    for (const f of files)
      if (!assigned.has(f.name)) {
        let id = idFor(f.name);
        while (next.has(id)) id = alias(id + f.name);
        add(id, f);
      }
    this.records = next;
    this.persist();
    return assigned;
  }
}
