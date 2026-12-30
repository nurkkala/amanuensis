import { marked } from "marked";
import DOMPurify from "dompurify";
import { strToU8, zipSync } from "fflate";
export function lmsPackage(content: string) {
  const safe = DOMPurify.sanitize(marked.parse(content, { async: false }), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["form", "style", "img", "video", "audio", "iframe", "object", "embed"],
    FORBID_ATTR: ["style"],
  });
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Course</title></head><body><main>' +
    safe +
    "</main></body></html>";
  const manifest =
    '<?xml version="1.0" encoding="UTF-8"?><manifest identifier="course" xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"><organizations default="org"><organization identifier="org"><title>Course</title><item identifier="lesson" identifierref="page"><title>Course</title></item></organization></organizations><resources><resource identifier="page" type="webcontent" href="index.html"><file href="index.html"/></resource></resources></manifest>';
  return new Blob([new Uint8Array(zipSync({ "imsmanifest.xml": strToU8(manifest), "index.html": strToU8(html) }))], {
    type: "application/zip",
  });
}
