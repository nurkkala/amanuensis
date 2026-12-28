// A small XML reader for the well-formed XML that arXiv and PubMed return.
import { decodeEntities } from "./csl";

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: (XmlNode | string)[];
}

export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: "", attrs: {}, children: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?[^>]*>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const m of xml.matchAll(re)) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.children.push(m[1]);
    else if (m[6] !== undefined) top.children.push(decodeEntities(m[6]));
    else if (m[3]) {
      if (m[2]) {
        const at = stack.findLastIndex((n) => n.name === m[3]);
        if (at > 0) stack.length = at;
      } else {
        const node: XmlNode = { name: m[3], attrs: {}, children: [] };
        for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? "");
        top.children.push(node);
        if (!m[5]) stack.push(node);
      }
    }
  }
  return root;
}

export const kids = (n: XmlNode | undefined, name?: string): XmlNode[] => (n?.children.filter((c) => typeof c !== "string" && (!name || c.name === name)) as XmlNode[] | undefined) ?? [];

/** The first node down a path: at(article, "Journal", "Title"). */
export const at = (n: XmlNode | undefined, ...path: string[]): XmlNode | undefined => path.reduce<XmlNode | undefined>((x, name) => kids(x, name)[0], n);

export const text = (n: XmlNode | undefined): string => (n ? n.children.map((c) => (typeof c === "string" ? c : text(c))).join("") : "").replace(/\s+/g, " ").trim();

/** Inner markup kept as tags (for italics and sub/superscripts in titles). */
export const inner = (n: XmlNode | undefined): string =>
  (n?.children ?? []).map((c) => (typeof c === "string" ? c.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") : `<${c.name}>${inner(c)}</${c.name}>`)).join("");
