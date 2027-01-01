// @vitest-environment jsdom
import { expect, it } from "vitest";
import { open } from "./markdown/testing";
import { findMatches } from "./writeFind";

it("finds literal, word-bounded phrases across marks with Unicode-aware positions", () => {
  const editor = open("A 🔑 **curator’s** key costs $1.50. Código prékey key2 artist_key.\n\nKey\n\nring");
  try {
    const doc = editor.state.doc;
    const search = (query: string, whole = false) =>
      findMatches(doc, { query, whole, sensitive: false, headings: false }).map((m) =>
        doc.textBetween(m.from, m.to),
      );
    expect(search("curator's  key")).toEqual(["curator’s key"]);
    expect(search("$1.50")).toEqual(["$1.50"]);
    expect(search("key", true)).toEqual(["key", "Key"]);
    expect(search("key ring")).toEqual([]);
    expect(search(".*")).toEqual([]);
  } finally {
    editor.destroy();
  }
});
