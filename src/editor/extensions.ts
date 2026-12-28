import type { Extensions } from "@tiptap/core";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import Highlight from "@tiptap/extension-highlight";
import Image from "@tiptap/extension-image";
import { BlockMath, InlineMath } from "@tiptap/extension-mathematics";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { TableKit } from "@tiptap/extension-table";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import { CharacterCount, Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { common, createLowlight } from "lowlight";
import { Annotations } from "./annotations";
import { Citation } from "./citation";
import { SlashCommands } from "./slash";

const lowlight = createLowlight(common);

export const mathHandlers = {
  edit: (_kind: "inline" | "block", _latex: string, _pos: number) => {},
};

export function buildExtensions(): Extensions {
  return [
    StarterKit.configure({
      codeBlock: false,
      link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" } },
    }),
    CodeBlockLowlight.configure({ lowlight, defaultLanguage: null }),
    InlineMath.configure({
      katexOptions: { throwOnError: false },
      onClick: (node, pos) => mathHandlers.edit("inline", node.attrs.latex, pos),
    }),
    BlockMath.configure({
      katexOptions: { throwOnError: false, displayMode: true },
      onClick: (node, pos) => mathHandlers.edit("block", node.attrs.latex, pos),
    }),
    TableKit.configure({ table: { resizable: false } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Image,
    Highlight,
    Subscript,
    Superscript,
    Citation,
    Placeholder.configure({
      placeholder: ({ node, pos }) => {
        if (node.type.name === "heading") return "Heading";
        return pos === 0 ? "Start writing, or type / for blocks, equations and the Amanuensis…" : "Type / for commands";
      },
      showOnlyCurrent: true,
    }),
    CharacterCount,
    Annotations,
    SlashCommands,
    Markdown.configure({ indentation: { style: "space", size: 2 } }),
  ];
}
