import { Marked } from "marked";
import DOMPurify from "dompurify";
import { strToU8 } from "fflate";
import { pack } from "./resources";
export async function lmsPackage(content: string) {
  const files: Record<string, Uint8Array> = {};
  const images = new Map<string, string>();
  const parser = new Marked({
    renderer: {
      html: () => "",
      image({ href, text }) {
        const alt = text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
        const match = /^(?:\.\/)?assets\/([\w-]+)\/([\w-]+\.(png|jpeg|jpg|gif|webp|avif))$/i.exec(href);
        if (!match) return "[Image omitted · " + alt + "]";
        const path = "media/image" + images.size + "." + match[3];
        images.set(path, "/api/assets/" + match[1] + "/" + match[2]);
        return '<img src="' + path + '" alt="' + alt + '">';
      },
    },
  });
  const safe = DOMPurify.sanitize(parser.parse(content, { async: false }), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["form", "style", "video", "audio", "iframe", "object", "embed"],
    FORBID_ATTR: ["style", "srcset"],
  });
  let total = 0;
  for (const [path, url] of images) {
    const r = await fetch(url, { redirect: "error" });
    if (!r.ok || !/^image\/(png|jpeg|gif|webp|avif)\b/i.test(r.headers.get("content-type") ?? ""))
      throw Error("Check missing or unsupported image " + url);
    files[path] = new Uint8Array(await r.arrayBuffer());
    total += files[path].length;
    if (total > 100000000) throw Error("Images exceed 100 MB.");
  }
  files["index.html"] = strToU8(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\'"><title>Course</title></head><body><main>' +
      safe +
      "</main></body></html>",
  );
  const refs = Object.keys(files)
    .map((f) => '<file href="' + f + '"/>')
    .join("");
  files["imsmanifest.xml"] = strToU8(
    '<?xml version="1.0" encoding="UTF-8"?><manifest identifier="course" xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"><organizations default="org"><organization identifier="org"><title>Course</title><item identifier="lesson" identifierref="page"><title>Course</title></item></organization></organizations><resources><resource identifier="page" type="webcontent" href="index.html">' +
      refs +
      "</resource></resources></manifest>",
  );
  return pack(files);
}
