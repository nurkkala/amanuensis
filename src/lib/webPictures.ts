// Pictures linked from the web. The page never fetches one itself, because asking a site for a
// picture tells it that the document is open. Until the author chooses to see it, a picture is a
// notice with its address; then Amanuensis's server fetches it, and the page shows that copy.
import { access, guardedRequest } from "./privacy";
import { createStore } from "./store";

type State = { is: "loading" } | { is: "shown"; url: string } | { is: "failed"; why: string };

/** By address, for as long as the page is open. An address that isn't here is waiting for the author. */
export const webPictures = createStore<Record<string, State | undefined>>({});

/** The full address of a picture on another site, or null for one that isn't. */
export function webAddress(src: string): string | null {
  const address = src.trim();
  return address.startsWith("//") ? `https:${address}` : /^https?:\/\//i.test(address) ? address : null;
}

async function load(address: string, unasked: boolean) {
  const now = webPictures.get()[address]?.is;
  if (now === "loading" || now === "shown") return;
  webPictures.set({ [address]: { is: "loading" } });
  const settle = (state?: State) => webPictures.set({ [address]: state });
  try {
    const res = await guardedRequest("/api/pictures/web", {
      method: "POST",
      // The author's own click may ask for approval from Local only, for this one address.
      headers: { "content-type": "application/json", ...(unasked ? {} : { "x-cloud": "ask" }) },
      body: JSON.stringify({ url: address, unasked }),
    });
    if (res.ok) settle({ is: "shown", url: URL.createObjectURL(await res.blob()) });
    else if (res.status === 403) settle(); // not approved
    else settle({ is: "failed", why: ((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The picture couldn't be fetched (${res.status}).` });
  } catch (err) {
    settle({ is: "failed", why: (err as Error).message });
  }
}

/** “Show this picture”: the address goes through the usual approval first. */
export const showPicture = (address: string) => load(address, false);

/** A picture the author put in the document loads by itself, except in Local only. */
export function loadOwnPicture(address: string) {
  if (access.get().ask && !webPictures.get()[address]) void load(address, true);
}

/** Run when a web picture may look different: it arrived, or the tab's access changed. */
export function watchPictures(run: () => void) {
  const stop = [webPictures.subscribe(run), access.subscribe(run)];
  return () => stop.forEach((s) => s());
}

export const SHOW_PICTURE = "data-show-picture";

/** What stands in for a picture that hasn't been fetched. `doc` may be a document that is never on show. */
export function pictureNotice(address: string, alt = "", { state = webPictures.get()[address], offline = access.get().offline, doc = document } = {}): HTMLElement {
  const part = (tag: string, cls: string, text: string) => {
    const e = doc.createElement(tag);
    e.className = cls;
    e.textContent = text;
    return e;
  };
  const notice = part("span", "web-picture", "");
  const words = state?.is === "loading" ? "Fetching the picture…" : state?.is === "failed" ? `The picture couldn't be shown: ${state.why}` : "Picture on the web, not loaded";
  notice.append(part("span", "web-picture-words", words + (alt && !state ? `: ${alt}` : "")), " ", part("span", "web-picture-address", address));
  if (state?.is !== "loading" && !offline) {
    const button = part("button", "web-picture-show", "Show this picture");
    button.setAttribute("type", "button");
    button.setAttribute(SHOW_PICTURE, address);
    notice.append(" ", button);
  }
  return notice;
}

/** For a click anywhere in text that has notices in it. */
export function pictureClick(e: { target: EventTarget | null; preventDefault: () => void }) {
  const address = (e.target as Element | null)?.closest?.(`[${SHOW_PICTURE}]`)?.getAttribute(SHOW_PICTURE);
  if (!address) return;
  e.preventDefault(); // the notice may be inside a link
  void showPicture(address);
}
