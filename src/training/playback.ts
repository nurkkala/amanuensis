import type { Step, Tour } from "./catalog";

const key = (tour: Tour) => "am-tour:" + tour.id;
export function progress(tour: Tour) {
  try {
    const stored = localStorage.getItem(key(tour));
    if (stored) {
      const { version, step, seen } = JSON.parse(stored);
      if (version !== tour.version) return { step: 0, seen: false, label: "Updated" };
      if (Number.isInteger(step) && step >= 0 && step < tour.steps.length) {
        return {
          step,
          seen: seen === true,
          label:
            seen === true ? "Seen" : step === 0 ? "Introduction" : "Step " + step + " of " + (tour.steps.length - 1),
        };
      }
    }
  } catch {
    /* Browsers may disallow persistent storage. */
  }
  return { step: 0, seen: false, label: "New" };
}
export function remember(tour: Tour, step: number, finished = false) {
  try {
    const seen = finished || progress(tour).seen;
    localStorage.setItem(key(tour), JSON.stringify({ version: tour.version, step, seen }));
    return true;
  } catch {
    return false;
  }
}

function delay(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}
async function waitFor(doc: Document, { selector, contains }: Step["target"], signal: AbortSignal) {
  const until = Date.now() + 10000;
  do {
    signal.throwIfAborted();
    const match = Array.from(doc.querySelectorAll<HTMLElement>(selector)).find(
      (el) => el.getClientRects().length && (!contains || el.textContent?.includes(contains)),
    );
    if (match) return match;
    await delay(60);
  } while (Date.now() < until);
  throw Error("Could not find " + (contains || selector));
}
const reveal = (el: HTMLElement) => el.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
export async function perform(doc: Document, step: Step, signal: AbortSignal, quick: boolean) {
  const realm = doc.defaultView!;
  if (realm.frameElement?.getAttribute("data-am-training") !== "first")
    await waitFor(doc, { selector: ".ProseMirror h1" }, signal);
  for (const action of step.actions) {
    signal.throwIfAborted();
    if (action.kind === "warning") {
      realm.dispatchEvent(new realm.Event("am-training-warning"));
      continue;
    }
    if (action.kind === "write") {
      await waitFor(doc, { selector: ".page.of-parts .ProseMirror" }, signal);
      for (const char of action.value) {
        signal.throwIfAborted();
        realm.dispatchEvent(new realm.CustomEvent("am-practice-type", { detail: char }));
        if (!quick) await delay(24);
      }
      await delay(70);
      continue;
    }
    const el = await waitFor(doc, action.target, signal);
    reveal(el);
    if (!quick) await delay(250);
    signal.throwIfAborted();
    if (action.kind === "pick") {
      el.dispatchEvent(new realm.MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    } else if (action.kind === "click") {
      if (!el.isConnected) throw Error("The control changed. Please retry.");
      el.click();
    } else if (action.kind === "choose") {
      const select = el as HTMLSelectElement;
      const option = Array.from(select.options).find((o) => o.text.includes(action.value!));
      if (!option) throw Error("The selection is unavailable.");
      select.value = option.value;
      select.dispatchEvent(new realm.Event("change", { bubbles: true }));
    } else {
      // Use the input's native setter so React observes the edit on the input event.
      const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!;
      const value = action.value!;
      for (let i = quick ? value.length : 1; i <= value.length; i++) {
        signal.throwIfAborted();
        set.call(el, value.slice(0, i));
        el.dispatchEvent(new realm.Event("input", { bubbles: true }));
        if (!quick) await delay(35);
      }
    }
    await delay(quick ? 20 : 100);
  }
  const target = await waitFor(doc, step.target, signal);
  if (!quick) reveal(target);
  return target;
}

// The presentation frame keeps the full desktop layout. On small screens pan
// to the demonstrated control instead of shrinking every word to phone width.
export function spotlight(frame: HTMLIFrameElement, target: HTMLElement, ring: HTMLElement) {
  const stage = frame.parentElement!;
  const w = stage.clientWidth,
    h = stage.clientHeight;
  const width = Math.max(w, 1200);
  const height = Math.max(h, 630);
  frame.width = String(width);
  frame.height = String(height);
  const r = target.getBoundingClientRect();
  const scale = Math.min(
    1,
    Math.max(0.72, Math.min(w / width, h / height)),
    Math.max(0.47, (w - 16) / r.width),
    Math.max(0.5, (h - 12) / r.height),
  );
  function position(size: number, space: number, center: number) {
    if (space >= size * scale) return (space - size * scale) / 2;
    return Math.min(0, Math.max(space - size * scale, space / 2 - center * scale));
  }
  const x = position(width, w, r.left + r.width / 2),
    y = position(height, h, r.top + r.height / 2);
  frame.style.transform = "translate(" + x + "px," + y + "px) scale(" + scale + ")";
  const left = Math.max(3, x + r.left * scale - 4),
    top = Math.max(3, y + r.top * scale - 4);
  Object.assign(ring.style, {
    left: left + "px",
    top: top + "px",
    width: Math.max(0, Math.min(w - 3, x + r.right * scale + 4) - left) + "px",
    height: Math.max(0, Math.min(h - 3, y + r.bottom * scale + 4) - top) + "px",
  });
}
