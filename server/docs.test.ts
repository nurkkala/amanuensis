import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync, lstatSync, chmodSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "am-docs-"));
process.env.AMANUENSIS_DOCS = dir;
const docs = await import("./docs.js");
const { listVersions, readVersion } = await import("./history.js");
const { readState, writeState } = await import("./doc-state.js");
const { writeFileAtomic } = await import("./fs-safe.js");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const file = (id: string) => path.join(dir, `${id}.md`);
const make = (id: string, text: string) => (writeFileSync(file(id), text), docs.loadDoc(id).rev);
const kinds = (id: string) => listVersions(docs.sidecarDir(id)).map((v) => v.kind);

describe("saving", () => {
  it("saves when the base matches and refuses when it doesn't", () => {
    const rev = make("a", "one");
    const ok = docs.saveDoc("a", { markdown: "two", base: rev, session: "s1", seq: 1 });
    expect(ok.ok).toBe(true);
    const no = docs.saveDoc("a", { markdown: "three", base: rev, session: "s2", seq: 1 });
    expect(no).toMatchObject({ ok: false, conflict: true, deleted: false, markdown: "two", rev: ok.rev });
    expect(readFileSync(file("a"), "utf8")).toBe("two");
  });

  it("never conflicts a tab with its own last save", () => {
    const rev = make("b", "one");
    docs.saveDoc("b", { markdown: "two", base: rev, session: "s", seq: 1 });
    expect(docs.saveDoc("b", { markdown: "three", base: rev, session: "s", seq: 2 }).ok).toBe(true);
    // …but does once somebody else has written.
    writeFileSync(file("b"), "outside");
    expect(docs.saveDoc("b", { markdown: "four", base: rev, session: "s", seq: 3 }).ok).toBe(false);
  });

  it("ignores a save that arrives after a later one from the same tab", () => {
    const rev = make("c", "one");
    docs.saveDoc("c", { markdown: "newest", base: rev, session: "s", seq: 5 });
    expect(docs.saveDoc("c", { markdown: "older", base: rev, session: "s", seq: 4 }).ok).toBe(true);
    expect(readFileSync(file("c"), "utf8")).toBe("newest");
    expect(docs.loadDoc("c").writers).toEqual({ s: 5 });
  });

  it("reports a deleted file and only re-creates it on request", () => {
    const rev = make("d", "one");
    rmSync(file("d"));
    expect(docs.currentRev("d")).toBeNull();
    expect(docs.saveDoc("d", { markdown: "x", base: rev })).toMatchObject({ ok: false, deleted: true, rev: null });
    expect(docs.saveDoc("d", { markdown: "x", base: null }).ok).toBe(true);
    expect(docs.saveDoc("d", { markdown: "y", base: null }).ok).toBe(false);
  });

  it("keeps what an unconditional or a resolving save replaces", () => {
    make("e", "first");
    docs.saveDoc("e", { markdown: "second" });
    docs.saveDoc("e", { markdown: "third", base: docs.currentRev("e"), keep: "theirs" });
    expect(kinds("e")).toEqual(["theirs", "replaced"]);
  });

  it("refuses a save without text, and ids that leave the folder", () => {
    make("f", "text");
    expect(() => docs.saveDoc("f", {} as never)).toThrow();
    expect(readFileSync(file("f"), "utf8")).toBe("text");
    for (const id of ["../x", "a/b", "", ".hidden", "a.b"]) expect(() => docs.saveDoc(id, { markdown: "x" })).toThrow("Invalid");
  });

  it("notices a same-length outside change", () => {
    const rev = make("g", "aaaa");
    expect(docs.currentRev("g")).toBe(rev);
    writeFileSync(file("g"), "bbbb");
    expect(docs.currentRev("g")).not.toBe(rev);
  });
});

describe("atomic writes", () => {
  it("leaves no temporary files, keeps the mode and follows links", () => {
    const real = path.join(dir, "real.txt");
    const link = path.join(dir, "link.txt");
    writeFileSync(real, "old");
    chmodSync(real, 0o600);
    symlinkSync(real, link);
    writeFileAtomic(link, "new ✓");
    expect(readFileSync(real, "utf8")).toBe("new ✓");
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(statSync(real).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("leaves the old file alone when it can't write", () => {
    const sub = path.join(dir, "locked");
    mkdirSync(sub);
    const f = path.join(sub, "x.txt");
    writeFileSync(f, "old");
    chmodSync(sub, 0o500);
    expect(() => writeFileAtomic(f, "new")).toThrow();
    chmodSync(sub, 0o700);
    expect(readFileSync(f, "utf8")).toBe("old");
    expect(readdirSync(sub)).toEqual(["x.txt"]);
  });
});

describe("trash", () => {
  it("takes the sidecar and images along, and brings them back", () => {
    make("t", "---\ntitle: Tee\n---\n\n![x](assets/t/x.png)");
    writeState(docs.sidecarDir("t"), { v: 1 });
    mkdirSync(path.join(dir, "assets/t"), { recursive: true });
    writeFileSync(path.join(dir, "assets/t/x.png"), "png");
    docs.trashDoc("t");
    expect([existsSync(file("t")), existsSync(docs.sidecarDir("t")), existsSync(path.join(dir, "assets/t"))]).toEqual([false, false, false]);
    const [item] = docs.listTrash();
    expect(item).toMatchObject({ docId: "t", title: "Tee" });
    // The name has been taken meanwhile: come back under another, images included.
    make("t", "new one");
    const id = docs.restoreTrashed(item.id);
    expect(id).toBe("t-2");
    expect(readFileSync(file("t-2"), "utf8")).toContain("assets/t-2/x.png");
    expect(existsSync(path.join(dir, "assets/t-2/x.png"))).toBe(true);
    expect(readState(docs.sidecarDir("t-2"))).toEqual({ v: 1 });
    expect(readFileSync(file("t"), "utf8")).toBe("new one");
    expect(docs.listTrash()).toEqual([]);
    expect(() => docs.restoreTrashed("../../etc-1234567890123")).toThrow("Invalid");
  });

  it("doesn't give a new document an old one's leftovers", () => {
    mkdirSync(docs.sidecarDir("ghost"), { recursive: true });
    mkdirSync(path.join(dir, "assets/ghost-2"), { recursive: true });
    expect(docs.createDoc("Ghost", "general")).toBe("ghost-3");
  });

  it("keeps a deleted document and a new one of the same name apart, library and all", () => {
    const old = docs.createDoc("Same name", "general");
    const lib = (id: string) => path.join(docs.sidecarDir(id), "library/paper.json");
    docs.saveDoc(old, { markdown: "old text" }); // leaves a version in its history
    mkdirSync(path.dirname(lib(old)), { recursive: true });
    writeFileSync(lib(old), "old source");
    const versions = listVersions(docs.sidecarDir(old)).length;
    expect(versions).toBeGreaterThan(0);
    docs.trashDoc(old);

    const fresh = docs.createDoc("Same name", "general");
    expect(fresh).toBe(old);
    expect(existsSync(docs.sidecarDir(fresh))).toBe(false);
    docs.saveDoc(fresh, { markdown: "new text", base: docs.currentRev(fresh) });
    writeState(docs.sidecarDir(fresh), { mine: true });

    const back = docs.restoreTrashed(docs.listTrash().find((t) => t.docId === old)!.id);
    expect(back).toBe(`${old}-2`);
    expect(readFileSync(file(back), "utf8")).toBe("old text");
    expect(readFileSync(lib(back), "utf8")).toBe("old source");
    expect(listVersions(docs.sidecarDir(back))).toHaveLength(versions);
    // The newer document is untouched.
    expect(readFileSync(file(fresh), "utf8")).toBe("new text");
    expect(readState(docs.sidecarDir(fresh))).toEqual({ mine: true });
    expect(existsSync(lib(fresh))).toBe(false);
  });
});

describe("notes file", () => {
  it("sets a damaged file aside and carries on", () => {
    make("n", "x");
    const side = docs.sidecarDir("n");
    writeState(side, { a: 1 });
    writeFileSync(path.join(side, "state.json"), '{"a": 1');
    expect(readState(side)).toBeNull();
    expect(existsSync(path.join(side, "state.corrupt.json"))).toBe(true);
    expect(() => writeState(side, [1])).toThrow();
  });
});

it("history reads back exactly what was kept", () => {
  const text = "---\ntitle: x\n---\n\nTabs\tand trailing  \n\n\n";
  make("h", text);
  docs.saveDoc("h", { markdown: "other words", base: docs.currentRev("h") });
  const [v] = listVersions(docs.sidecarDir("h"));
  expect(readVersion(docs.sidecarDir("h"), v.id)).toBe(text);
  expect(() => readVersion(docs.sidecarDir("h"), "../../h")).toThrow("Invalid");
});

it("round-trips external filenames, including through trash and cached listings", () => {
  const name = "Ålice notes.v2";
  const text = "\uFEFF---\r\ntitle: External\r\n...\r\nOne two";
  writeFileSync(file(name), text);
  const entry = docs.listDocs().find(d => d.title === "External")!;
  expect(entry.words).toBe(2);
  expect(docs.loadDoc(entry.id).markdown).toBe(text);
  docs.saveDoc(entry.id, { markdown: "Updated" });
  expect(readFileSync(file(name), "utf8")).toBe("Updated");
  expect(docs.listDocs().find(d => d.id === entry.id)?.words).toBe(1);
  docs.trashDoc(entry.id);
  docs.restoreTrashed(docs.listTrash().find(d => d.docId === entry.id)!.id);
  expect(readFileSync(file(name), "utf8")).toBe("Updated");
});

it("tracks an external rename across a save, name reuse and restore",async()=>{
 const {renameSync}=await import("node:fs");
 const id=docs.createDoc("Old filename","general");
 docs.saveDoc(id,{markdown:"Chapter"});
 renameSync(file(id),file("New filename"));
 writeFileSync(file(id),"Unrelated");
 const all=docs.listDocs();
 expect(docs.readDoc(id)).toBe("Chapter");
 const other=all.find(x=>x.title===id)!;
 expect(other.id).not.toBe(id);
 expect(docs.readDoc(other.id)).toBe("Unrelated");
 docs.trashDoc(id);
 const restored=docs.restoreTrashed(docs.listTrash().find(x=>x.docId===id)!.id);
 expect(docs.readDoc(restored)).toBe("Chapter");
 expect(docs.readDoc(other.id)).toBe("Unrelated");
});

it("keeps branch revisions independent of the saved manuscript", async()=>{
 const {workshop}=await import("./routes/workshop");
 const id=docs.createDoc("Alternates","general"),base=docs.readDoc(id);
 const action={op:"branch",name:"Alternate",base,text:"New",rev:null};
 const [branch]=workshop(id,action).branches;
 expect(()=>workshop(id,action)).toThrow("changed elsewhere");
 expect(workshop(id,{...action,rev:branch.rev,text:"Later"}).branches[0].text).toBe("Later");
 expect(docs.readDoc(id)).toBe(base);
});

it("protects course checkpoints from stale saves and stale comparisons",async()=>{
 const {workshop}=await import("./routes/workshop");
 const id=docs.createDoc("Checkpoint","curriculum");
 const inspect=()=>workshop(id,{op:"inspect"});
 const version=inspect().courseVersion;
 const save={op:"checkpoint",base:null,version};
 const first=workshop(id,save);
 expect(first.checkpoint?.chapters[0].markdown).toEqual(docs.readDoc(id));
 expect(()=>workshop(id,save)).toThrow("course changed");
 docs.saveDoc(id,{markdown:"Revised lesson"});
 expect(()=>workshop(id,{...save,base:first.checkpointRev})).toThrow("course changed");
 expect(inspect().checkpointRev).toBe(first.checkpointRev);
});

describe("a file that isn't UTF-8", () => {
  const bytes = Buffer.from("---\ntitle: Latin\n---\n\nR\u00e9sum\u00e9 ![x](assets/latin/x.png)\n", "latin1");
  const same = (f: string) => expect(readFileSync(f).equals(bytes)).toBe(true);

  it("is listed, but never opened or saved over", () => {
    writeFileSync(file("latin"), bytes);
    expect(docs.listDocs().find((d) => d.id === "latin")?.title).toBe("Latin");
    expect(() => docs.loadDoc("latin")).toThrow("latin.md isn't UTF-8 text");
    expect(() => docs.readDoc("latin")).toThrow("latin.md isn't UTF-8 text");
    const base = docs.currentRev("latin");
    for (const req of [{ markdown: "x" }, { markdown: "x", base }, { markdown: "x", base, keep: "theirs" as const }])
      expect(() => docs.saveDoc("latin", req)).toThrow("latin.md isn't UTF-8 text");
    same(file("latin"));
    expect(kinds("latin")).toEqual([]);
  });

  it("is safe if it turns up while the document is open", () => {
    const rev = make("turned", "one");
    docs.saveDoc("turned", { markdown: "two", base: rev, session: "s", seq: 1 });
    writeFileSync(file("turned"), bytes);
    expect(() => docs.saveDoc("turned", { markdown: "three", base: rev, session: "s", seq: 2 })).toThrow("isn't UTF-8");
    same(file("turned"));
  });

  it("goes to the trash and back unchanged, even under another name", () => {
    writeFileSync(file("latin"), bytes);
    docs.trashDoc("latin");
    make("latin", "new one");
    expect(docs.restoreTrashed(docs.listTrash().find((t) => t.docId === "latin")!.id)).toBe("latin-2");
    same(file("latin-2"));
  });

  it("is told apart from UTF-8 text that holds a replacement character or a byte order mark", () => {
    const text = "\ufeffA \ufffd stays\n";
    const rev = make("odd", text);
    expect(docs.loadDoc("odd").markdown).toBe(text);
    expect(docs.saveDoc("odd", { markdown: `${text}More`, base: rev }).ok).toBe(true);
  });
});
