import DOMPurify from "dompurify";
import katex from "katex";
import { marked } from "marked";
import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { access } from "../lib/privacy";
import { createStore, useStore } from "../lib/store";
import { loadOwnPicture, pictureClick, pictureNotice, SHOW_PICTURE, webPictures } from "../lib/webPictures";

// ------------------------------------------------------------------ icons

const paths: Record<string, string> = {
  cloud: "M6 19a5 5 0 0 1-.6-10 7 7 0 0 1 13.5 1.1A4.5 4.5 0 0 1 18 19Z",
  chip: "M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2",
  question: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 4.5 2.6Q12 12 12 14m0 3v.1",
  orbit: "M12 5a8.5 8.5 0 1 0 7 7M10 5q-8 9 0 17M11 22q4-5 3-10M2 13h17M18 1l1.5 3.5L23 6l-3.5 1.5L18 11l-1.5-3.5L13 6l3.5-1.5Z",
  wand: "m3 18 12-12 3 3L6 21zM11 10l3 3M6 2v5M3.5 4.5h5M19 14v6M16 17h6M20 2v2M19 3h2",
  starburst: "M12 1.5C13.8 9 15 10 22.5 12 15 14 14 15 12 22.5 10 15 9 14 1.5 12 9 10 10 9 12 1.5Z",
  plus: "M12 5v14M5 12h14",
  search: "m21 21-4.3-4.3M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14Z",
  check: "m5 12 5 5L20 7",
  x: "M6 6l12 12M18 6 6 18",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.5 7.5 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.5 7.5 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z",
  doc: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Zm0 0v5h5M9 13h6M9 17h6",
  trash: "M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3",
  panel: "M4 4h16v16H4zM15 4v16",
  sidebar: "M4 4h16v16H4zM9 4v16",
  pin: "M8 3h8l-1 7 4 4v1H5v-1l4-4-1-7zM12 15v6",
  focus: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z",
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14ZM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  chat: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12Z",
  flask: "M9 3h6M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.5L14 9V3",
  margin: "M4 6h10M4 12h10M4 18h7M18 5v14",
  link: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
  bold: "M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z",
  italic: "M19 4h-9M14 20H5M15 4 9 20",
  code: "m8 8-4 4 4 4M16 8l4 4-4 4",
  sigma: "M18 4H6l6 8-6 8h12",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z",
  globe: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20",
  stop: "M6 6h12v12H6z",
  download: "M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3",
  export: "M12 15V3m0 0L8 7m4-4 4 4M6 11H5v10h14V11h-1",
  print: "M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z",
  outline: "M4 5h4M4 12h4M4 19h4M11 5h9M14 12h6M14 19h6",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  flow: "M3 9h6v6H3z M15 3h6v6h-6z M15 15h6v6h-6z M9 12h3V6h3 M12 12v6h3",
  pulse: "M3 12h4l3-8 4 16 3-8h4",
  history: "M4 4v5h5M4.6 9a8 8 0 1 1-.6 4.5M12 8v4.5l3 2",
  refresh: "M20 11a8 8 0 0 0-14.7-4.3L4 8M4 4v4h4M4 13a8 8 0 0 0 14.7 4.3L20 16m0 4v-4h-4",
};

/** Amanuensis's own mark: the nib of a fountain pen. The browser tab's icon in index.html is the same shape. */
const NIB = "M7.6 1.5h8.8l.8 4.2c1.5 2.3 2.3 4.4 2.3 6.4 0 3.6-3 7-7.5 10.9-4.5-3.9-7.5-7.3-7.5-10.9 0-2 .8-4.1 2.3-6.4zM11.3 13.9v6.2h1.4v-6.2a2.3 2.3 0 1 0-1.4 0z";

export function Icon({ name, size = 16, className }: { name: keyof typeof paths | string; size?: number; className?: string }) {
  if (name === "nib")
    return (
      <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden>
        <path d={NIB} />
      </svg>
    );
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={paths[name] ?? ""} />
    </svg>
  );
}

// ------------------------------------------------------------------ markdown (for model output)

marked.use({ gfm: true, breaks: false });

function renderMath(html: string) {
  return html
    .replace(/\$\$([^$]+)\$\$/g, (_, tex) => {
      try {
        return katex.renderToString(tex, { displayMode: true, throwOnError: false });
      } catch {
        return tex;
      }
    })
    .replace(/(^|[^\\$])\$([^$\n]+?)\$/g, (_, pre, tex) => {
      try {
        return pre + katex.renderToString(tex, { throwOnError: false });
      } catch {
        return pre + tex;
      }
    });
}

/** CSS that may fetch something, in a style or an SVG attribute. An escape could hide the word. */
const LOADS = /\\|url\(|image|src\(/i;

/** The address of a picture on another site, however it was written. */
function elsewhere(src: string): string | null {
  try {
    const url = new URL(src, location.href);
    return /^https?:$/.test(url.protocol) && url.origin !== location.origin ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Safe HTML that asks no other site for anything. The address of a picture can carry the author's
 * own words away, so one on the web is a notice until the author chooses to see it.
 */
export function markdownHtml(text: string, pictures = webPictures.get(), offline = access.get().offline) {
  const raw = marked.parse(text, { async: false }) as string;
  // The parsed page is never on show, so nothing in it loads while it is being cleaned.
  const body = DOMPurify.sanitize(renderMath(raw), {
    RETURN_DOM: true,
    FORBID_TAGS: ["style", "video", "audio", "source", "track", "image", "feimage"],
    FORBID_ATTR: ["srcset", "poster", "background"],
  });
  if (!body) return "";
  for (const el of body.querySelectorAll("[src]:not(img)")) el.removeAttribute("src");
  for (const el of body.querySelectorAll("[style], svg, svg *")) {
    for (const { name, value } of [...el.attributes]) if (LOADS.test(value)) el.removeAttribute(name);
  }
  for (const img of body.querySelectorAll("img")) {
    const address = elsewhere(img.getAttribute("src") ?? "");
    if (!address) continue;
    const state = pictures[address];
    if (state?.is === "shown") img.setAttribute("src", state.url);
    else img.replaceWith(pictureNotice(address, img.alt, { state, offline, doc: body.ownerDocument }));
  }
  for (const a of body.querySelectorAll("a")) {
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
  }
  return body.innerHTML;
}

/** `own`: the author's document, whose pictures load by themselves outside Local only. A model's never do. */
export function useMarkdownHtml(text: string, own = false) {
  const pictures = useStore(webPictures, (s) => s);
  const { ask, offline } = useStore(access, (s) => s);
  const html = useMemo(() => markdownHtml(text, pictures, offline), [text, pictures, offline]);
  useEffect(() => {
    if (!own || !ask || !html.includes(SHOW_PICTURE)) return;
    for (const el of new DOMParser().parseFromString(html, "text/html").querySelectorAll(`[${SHOW_PICTURE}]`)) loadOwnPicture(el.getAttribute(SHOW_PICTURE)!);
  }, [html, own, ask]);
  return html;
}

export function Markdown({ text, className, own }: { text: string; className?: string; own?: boolean }) {
  const html = useMarkdownHtml(text, own);
  return <div className={`md ${className ?? ""}`} onClick={pictureClick} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function MathPreview({ latex, display }: { latex: string; display: boolean }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex || "\\;", { displayMode: display, throwOnError: true });
    } catch (err) {
      return `<span class="math-error">${(err as Error).message.replace(/</g, "&lt;")}</span>`;
    }
  }, [latex, display]);
  return <div className="math-preview" dangerouslySetInnerHTML={{ __html: html }} />;
}

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function Spinner() {
  return <span className="spinner" aria-label="Working" />;
}

// ------------------------------------------------------------------ dialogs

interface DialogSpec {
  title: string;
  body: (close: (value: unknown) => void) => ReactNode;
  wide?: boolean;
  canDismiss?:()=>boolean;
}

const dialogs = createStore<{ stack: (DialogSpec & { id: number; resolve: (v: unknown) => void })[] }>({ stack: [] });
let dialogId = 0;

/** Open a modal; resolves with whatever the body passes to close(), or null on cancel. */
export function openDialog<T>(spec: DialogSpec): Promise<T | null> {
  return new Promise((resolve) => {
    dialogs.set((s) => ({ stack: [...s.stack, { ...spec, id: ++dialogId, resolve: resolve as (v: unknown) => void }] }));
  });
}

/**
 * Keep the keyboard in an open dialog. Safari doesn't focus a button when it's clicked, so
 * without this Esc and Tab would go to the page behind.
 */
export function DialogBox(props: ComponentProps<"div">) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    const before = document.activeElement as HTMLElement | null;
    if (el && !el.contains(before)) el.focus({ preventScroll: true });
    // A dialog opened from another one hands the keyboard back to it.
    return () => {
      const parent = before?.closest<HTMLElement>(".modal");
      if (parent?.isConnected) setTimeout(() => document.activeElement === document.body && parent.focus({ preventScroll: true }));
    };
  }, []);
  return <div {...props} ref={ref} tabIndex={-1} role="dialog" aria-modal="true" />;
}

/** One open dialog. */
function DialogFrame({ d, close }: { d: DialogSpec; close: (v: unknown) => void }) {
  const dismiss=()=>{if(!d.canDismiss||d.canDismiss())close(null)};
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && dismiss()}>
      <DialogBox className={`modal ${d.wide ? "modal-wide" : ""}`} aria-label={d.title} onKeyDown={(e) => e.key === "Escape" && dismiss()}>
        <div className="modal-head">
          <h2>{d.title}</h2>
          <button className="icon-btn" onClick={dismiss} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        {d.body(close)}
      </DialogBox>
    </div>
  );
}

export function DialogHost() {
  const stack = useStore(dialogs, (s) => s.stack);
  return (
    <>
      {stack.map((d) => {
        const close = (v: unknown) => {
          dialogs.set((s) => ({ stack: s.stack.filter((x) => x.id !== d.id) }));
          d.resolve(v);
        };
        return <DialogFrame key={d.id} d={d} close={close} />;
      })}
    </>
  );
}

export function promptText(title: string, opts: { label?: string; initial?: string; placeholder?: string; multiline?: boolean; chips?: string[] } = {}) {
  return openDialog<string>({
    title,
    body: (close) => <PromptBody close={close} {...opts} />,
  });
}

function PromptBody({ close, label, initial = "", placeholder, multiline, chips }: { close: (v: unknown) => void; label?: string; initial?: string; placeholder?: string; multiline?: boolean; chips?: string[] }) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const submit = () => value.trim() && close(value.trim());
  return (
    <div className="modal-body">
      {label && <label className="field-label">{label}</label>}
      {multiline ? (
        <textarea
          ref={ref}
          className="input"
          rows={4}
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && submit()}
        />
      ) : (
        <input ref={ref} className="input" value={value} placeholder={placeholder} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
      )}
      {chips && (
        <div className="chips">
          {chips.map((c) => (
            <button key={c} className="chip" onClick={() => setValue(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
      <div className="modal-actions">
        <span className="muted small">{multiline ? "⌘↵ to submit" : "↵ to submit"}</span>
        <button className="btn" onClick={() => close(null)}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={submit} disabled={!value.trim()}>
          OK
        </button>
      </div>
    </div>
  );
}

export function confirmDialog(title: string, message: string, okLabel = "OK") {
  return openDialog<boolean>({
    title,
    body: (close) => (
      <div className="modal-body">
        <p>{message}</p>
        <div className="modal-actions">
          <button className="btn" onClick={() => close(false)}>
            Cancel
          </button>
          <button className="btn btn-danger" onClick={() => close(true)} autoFocus>
            {okLabel}
          </button>
        </div>
      </div>
    ),
  });
}
