export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export function button(text: string, title: string, run: () => void, cls = "") {
  const b = el("button", cls, text);
  b.type = "button";
  b.title = title;
  b.addEventListener("click", run);
  return b;
}
// ------------------------------------------------------------------ size

const CSS_SIZE = /^\d+(?:\.\d+)?(?:%|px|in|cm|mm|em|pt)$/;
/** Pandoc's `width=`: a bare number is pixels. */
export const cssWidth = (width: string) => (/^\d+(\.\d+)?$/.test(width) ? `${width}px` : CSS_SIZE.test(width) ? width : "");

/** The box takes the width, so that what sits on the picture stays on it. */
export function setWidth(box: HTMLElement, width: string) {
  box.style.width = width;
  box.classList.toggle("fig-sized", !!width);
}

/** A handle that changes the width, in steps of 5% of the text's width. */
export function resizeHandle(box: HTMLElement, commit: (width: string) => void) {
  const handle = el("span", "fig-handle");
  handle.title = "Drag to resize";
  handle.addEventListener("pointerdown", (down) => {
    down.preventDefault();
    down.stopPropagation();
    const full = box.parentElement!.clientWidth;
    const start = box.getBoundingClientRect().width;
    const before = box.style.width;
    let percent = 0;
    handle.setPointerCapture(down.pointerId);
    const move = (e: PointerEvent) => {
      // The picture is centred, so it grows on both sides.
      percent = Math.min(100, Math.max(10, Math.round(((start + 2 * (e.clientX - down.clientX)) / full) * 20) * 5));
      setWidth(box, `${percent}%`);
      handle.dataset.size = `${percent}%`;
    };
    const stop = (e: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
      delete handle.dataset.size;
      if (e.type === "pointerup" && percent) commit(`${percent}%`);
      else setWidth(box, before);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  });
  return handle;
}

export function sizeButtons(commit: (width: string) => void) {
  return [
    button("Small", "A third of the text's width", () => commit("33%")),
    button("Medium", "Two thirds of the text's width", () => commit("66%")),
    button("Full", "The full width of the text", () => commit("100%")),
    button("Natural", "Its own size, up to the width of the text", () => commit("")),
  ];
}
