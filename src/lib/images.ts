// Pictures in the document: where the browser finds them, and storing new ones.
import type { StoredImage } from "../../shared/authoring";

/**
 * `assets/<docId>/name.png` is served by Amanuensis. Null for a file the page can't show, and for a
 * picture on the web, which webPictures.ts looks after.
 */
export function imageUrl(src: string): string | null {
  const own = /^(?:\.\/)?assets\/([\w-]+)\/([^?#]+)/.exec(src);
  if (own) {
    const name = own[2].split("/").map((part) => {
      try {
        return encodeURIComponent(decodeURIComponent(part));
      } catch {
        return encodeURIComponent(part);
      }
    });
    return `/api/assets/${own[1]}/${name.join("/")}`;
  }
  return /^data:image\//i.test(src) ? src : null;
}

/** The document a stored picture belongs to. */
export const ownerOf = (src: string) => /^(?:\.\/)?assets\/([\w-]+)\//.exec(src)?.[1] ?? null;

async function answer(res: Response): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as Partial<StoredImage> & { error?: string };
  if (!res.ok || !data.src) throw new Error(data.error ?? `The picture couldn't be stored (${res.status}).`);
  return data.src;
}

/** Store a picture with a document. Returns the src for its Markdown. */
export const uploadImage = async (docId: string, file: Blob, name: string) =>
  answer(await fetch(`/api/assets/${docId}?name=${encodeURIComponent(name)}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: file }));

export const copyImage = async (docId: string, src: string) =>
  answer(await fetch(`/api/assets/${docId}/copy`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ src }) }));

/**
 * The pictures in a paste or drop, or none if it should be handled as text. Office programs add a
 * picture of what was copied to its text, and browsers add the HTML of a copied image to its file.
 */
export function imagesIn(data: DataTransfer | null): File[] {
  const files = [...(data?.files ?? [])].filter((f) => f.type.startsWith("image/"));
  if (!files.length || !data) return [];
  const html = data.getData("text/html");
  if (!html) return files;
  const body = new DOMParser().parseFromString(html, "text/html").body;
  return body.textContent?.trim() || body.querySelectorAll("img").length > 1 ? [] : files;
}
