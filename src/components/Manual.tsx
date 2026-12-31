import { ids, tools } from "../lib/capabilities";
import { watch } from "../lib/discovery";
import { useLayoutEffect, useRef, useState } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import guide from "../../docs/user-guide.md?raw";
import theory from "../../docs/thop/README.md?raw";
import { Icon } from "./common";

const images = import.meta.glob(["../../docs/images/*.png", "../../docs/thop/diagrams/*.svg"], {
  eager: true,
  query: "?url",
  import: "default",
});
const repo = "https://github.com/nurkkala/amanuensis/blob/main/docs/";
type Book = "guide" | "theory";
const titles = { guide: "User guide", theory: "Theory of Operation" };
function render(text: string, folder: string) {
  const source = text.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (original, alt, path) => {
    const asset = images["../../docs/" + folder + path];
    return asset ? "![" + alt + "](" + asset + ")" : original;
  });
  const fragment =
    DOMPurify.sanitize(marked.parse(source, { async: false }), { RETURN_DOM_FRAGMENT: true }) ??
    document.createDocumentFragment();
  const sections = [];
  for (const heading of fragment.querySelectorAll("h1,h2,h3,h4")) {
    const title = heading.textContent!.trim();
    heading.id =
      "manual-" +
      title
        .toLowerCase()
        .replace(/[^\p{L}\p{N} _-]/gu, "")
        .replaceAll(" ", "-");
    const demos = folder ? [] : ids.filter((k) => "manual-" + tools[k].guide === heading.id);
    if (demos.length) {
      const details = document.createElement("details");
      details.className = "manual-tours";
      const summary = document.createElement("summary");
      summary.textContent = "Watch a demonstration";
      details.append(summary);
      for (const k of demos) {
        const button = document.createElement("button");
        button.dataset.watch = k;
        button.textContent = tools[k].question;
        details.append(button);
      }
      heading.after(details);
    }
    if (heading.tagName === "H2") sections.push({ title, id: heading.id });
  }
  for (const a of fragment.querySelectorAll("a")) {
    const url = a.getAttribute("href");
    if (!url) continue;
    if (url.startsWith("#")) a.href = "#manual-" + url.slice(1);
    else if (url === "thop/README.md" || url === "../user-guide.md") a.href = "#other-book";
    else {
      a.href = new URL(url, repo + folder).href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
  }
  for (const table of fragment.querySelectorAll("table")) {
    const wrapper = document.createElement("div");
    wrapper.className = "manual-table";
    table.replaceWith(wrapper);
    wrapper.append(table);
  }
  const content = document.createElement("article");
  content.append(fragment);
  return { html: content.innerHTML, sections };
}
const books = { guide: render(guide, ""), theory: render(theory, "thop/") };
export default function Manual({ initial, close, section }: { initial: Book; section: string; close: () => void }) {
  const [book, open] = useState(initial);
  const other = book === "guide" ? "theory" : "guide";
  const { html, sections } = books[book];
  const dialog = useRef<HTMLDialogElement>(null);
  const article = useRef<HTMLElement>(null);
  const [current, highlight] = useState("");
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    article.current!.scrollTop = 0;
    highlight("");
    if (book === "guide" && section) jump("manual-" + section);
  }, [book, section]);
  function jump(id: string) {
    if (id) document.getElementById(id)?.scrollIntoView({ block: "start" });
    else article.current!.scrollTop = 0;
  }
  return (
    <dialog
      className="manual"
      aria-label={titles[book]}
      ref={dialog}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <strong>{titles[book]}</strong>
        <button className="btn btn-small btn-ghost" onClick={() => open(other)}>
          {titles[other]}
        </button>
        <button className="icon-btn" aria-label="Close help" onClick={close}>
          <Icon name="x" />
        </button>
      </header>
      <nav aria-label="Sections">
        <button onClick={() => jump("")}>Back to top</button>
        {sections.map((s) => (
          <button key={s.id} aria-current={s.id === current ? "location" : undefined} onClick={() => jump(s.id)}>
            {s.title}
          </button>
        ))}
      </nav>
      <select aria-label="Jump to section" value={current} onChange={(e) => jump(e.target.value)}>
        <option value="">Back to top</option>
        {sections.map((s) => (
          <option key={s.id} value={s.id}>
            {s.title}
          </option>
        ))}
      </select>
      <article
        ref={article}
        onScroll={(e) => {
          const top = e.currentTarget.getBoundingClientRect().top + 38;
          highlight(
            sections.findLast((s) => (document.getElementById(s.id)?.getBoundingClientRect().top ?? Infinity) <= top)
              ?.id ?? "",
          );
        }}
        onClick={(e) => {
          const id = (e.target as HTMLElement).closest<HTMLElement>("[data-watch]")?.dataset.watch;
          const key = ids.find((k) => k === id);
          if (key) return watch(key);
          const href = (e.target as Element).closest("a")?.getAttribute("href");
          if (!href?.startsWith("#")) return;
          e.preventDefault();
          if (href === "#other-book") open(other);
          else jump(href.slice(1));
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </dialog>
  );
}
