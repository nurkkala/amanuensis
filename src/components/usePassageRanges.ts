import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/core";
import type { Range } from "../lib/workspace";

// Keep a check on its opening passage even if the author clicks elsewhere.
export function usePassageRanges(editor: Editor, initial: Range[]) {
  const [blocks, track] = useState(initial);
  useEffect(() => {
    function map({ transaction: t }: { transaction: import("@tiptap/pm/state").Transaction }) {
      if (t.docChanged)
        track((previous) =>
          previous.map((r) => ({ from: t.mapping.map(r.from, -1), to: t.mapping.map(r.to, 1) })),
        );
    }
    editor.on("transaction", map);
    return () => {
      editor.off("transaction", map);
    };
  }, [editor]);
  return blocks;
}
