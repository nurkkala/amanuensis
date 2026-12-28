// Parses Markdown with the app's own editor extensions, without a browser (tests only).
import { getSchema } from "@tiptap/core";
import { Node as PMNode } from "@tiptap/pm/model";
import { buildExtensions } from "../../editor/extensions";
import { PandocManager } from "../../editor/markdown/manager";
import { splitFrontMatter } from "../doc";
import { buildModel, type DocModel } from "./model";

const extensions = buildExtensions();
const schema = getSchema(extensions);
const manager = new PandocManager({ extensions });
manager.useSchema(schema);

export function modelOf(markdown: string): DocModel {
  return buildModel(docOf(markdown));
}

export function docOf(markdown: string): PMNode {
  return PMNode.fromJSON(schema, manager.parse(splitFrontMatter(markdown).body));
}
