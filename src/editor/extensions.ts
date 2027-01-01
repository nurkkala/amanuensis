import { WriteHighlights } from "./writeFind";
import type { Extensions } from "@tiptap/core";
import Code from "@tiptap/extension-code";
import Highlight from "@tiptap/extension-highlight";
import { BlockMath, InlineMath } from "@tiptap/extension-mathematics";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { TableKit } from "@tiptap/extension-table";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import { CharacterCount, Placeholder, Selection } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";
import katex from "katex";
import { Annotations } from "./annotations";
import { Citation } from "./citation";
import { CrossRefs } from "./crossrefs";
import { FigureCode, FigureImage, inlineImageView, TableCaption } from "./figure";
import { FigureFlags } from "./figureFlags";
import { ImagePaste } from "./imagePaste";
import { atomSource, PandocMarkdown } from "./markdown/manager";
import { FootnoteDef, FootnoteRef, InlineImage, PandocAttributes, PandocInput, RawBlock, RawInline, Written } from "./markdown/nodes";
import { Picks } from "./picks";
import { Pills } from "./pills";
import { SectionNote } from "./sectionNote";
import {Variables} from "./variables";
import { SlashCommands } from "./slash";

export const mathHandlers = {
  edit: (_kind: "inline" | "block", _latex: string, _pos: number) => {},
};

export function buildExtensions(): Extensions {
  return [
    StarterKit.configure({
      codeBlock: false,
      code: false,
      link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" } },
    }),
    FigureCode.configure({ defaultLanguage: null }),
    // Code can be bold, italic or a link, as in Markdown.
    Code.extend({ excludes: "code" }),
    InlineMath.extend({
      renderText: ({ node }) => atomSource("inlineMath", node.attrs) ?? "",
      addNodeView() {
        const parent = this.parent?.();
        return (props) => {
          const view = parent!(props);
          if (props.node.attrs.display) katex.render(props.node.attrs.latex, (view as { dom: HTMLElement }).dom, { throwOnError: false, displayMode: true });
          return view;
        };
      },
    }).configure({
      katexOptions: { throwOnError: false },
      onClick: (node, pos) => mathHandlers.edit("inline", node.attrs.latex, pos),
    }),
    BlockMath.extend({
      addNodeView() {
        const parent = this.parent?.();
        return (props) => {
          const view = parent!(props);
          if (props.node.attrs.pandocAttrs) (view as { dom: HTMLElement }).dom.dataset.pandocAttrs = props.node.attrs.pandocAttrs;
          return view;
        };
      },
    }).configure({
      katexOptions: { throwOnError: false, displayMode: true },
      onClick: (node, pos) => mathHandlers.edit("block", node.attrs.latex, pos),
    }),
    TableKit.configure({ table: { resizable: false } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    FigureImage,
    TableCaption,
    CrossRefs,
    FigureFlags,
    ImagePaste,
    Highlight,
    Subscript,
    Superscript,
    Citation,
    SectionNote,
    Placeholder.configure({
      placeholder: ({ node, pos }) => {
        if (node.type.name === "heading") return "Heading";
        return pos === 0 ? "Start writing, or type / for blocks, equations and Amanuensis…" : "Type / for commands";
      },
      showOnlyCurrent: true,
    }),
    Selection.configure({ className: "write-selection" }),
    CharacterCount,
    Variables,
    Annotations,
    SlashCommands,
    Picks,
    Pills,
    WriteHighlights,
    PandocAttributes,
    RawBlock,
    RawInline,
    Written,
    FootnoteRef,
    FootnoteDef,
    InlineImage.extend({ addNodeView: () => ({ node }) => inlineImageView(node) }),
    PandocInput,
    PandocMarkdown,
  ];
}
