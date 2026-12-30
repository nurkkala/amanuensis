// The list of languages for a code block: the usual ones for the web first, then all of them, with a box to search in.
import { ALL_LANGUAGES, COMMON, labelOf } from "./codeEditor";

const el = (tag: string, cls: string, text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
let close: (() => void) | null = null;

/** Opens under `anchor`. `choose` gets the name to put after ```, or "" for plain text. */
export function pickLanguage(anchor: HTMLElement, now: string, choose: (name: string) => void, done: () => void) {
  if (close) return close();
  const box = el("div", "lang-pick");
  const search = el("input", "lang-search") as HTMLInputElement;
  const list = el("div", "lang-list");
  search.placeholder = `Search ${ALL_LANGUAGES.length} languages`;
  search.setAttribute("role", "combobox");
  search.setAttribute("aria-label", "Search languages");
  search.setAttribute("aria-controls", (list.id = "lang-list"));
  search.setAttribute("aria-expanded", "true");
  search.spellcheck = false;
  list.setAttribute("role", "listbox");
  box.append(search, list);
  let all = false;
  let at = 0;
  let rows: { dom: HTMLElement; run: () => void }[] = [];

  const mark = (i: number) => {
    rows[at]?.dom.removeAttribute("aria-selected");
    at = Math.max(0, Math.min(rows.length - 1, i));
    rows[at]?.dom.setAttribute("aria-selected", "true");
    if (rows[at]) search.setAttribute("aria-activedescendant", (rows[at].dom.id = `lang-${at}`));
    rows[at]?.dom.scrollIntoView({ block: "nearest" });
  };
  const row = (label: string, run: () => void, cls = "") => {
    const dom = el("div", `lang-row ${cls}`, label);
    dom.setAttribute("role", "option");
    const i = rows.push({ dom, run }) - 1;
    dom.addEventListener("mousemove", () => i !== at && mark(i));
    dom.addEventListener("click", run);
    list.append(dom);
  };
  const language = (name: string) => row(labelOf(name), () => (finish(), choose(name)), name === now ? "now" : "");
  const show = () => {
    const q = search.value.trim().toLowerCase();
    rows = [];
    list.replaceChildren();
    if (q) {
      const hits = ALL_LANGUAGES.map((l) => ({ l, rank: Math.min(...l.words.map((w) => (w === q ? 0 : w.startsWith(q) ? 1 : w.includes(q) && q.length > 1 ? 2 : 9))) })).filter((h) => h.rank < 9);
      hits.sort((a, b) => a.rank - b.rank || a.l.label.localeCompare(b.l.label)).forEach((h) => language(h.l.name));
      if (!hits.length) list.append(el("div", "lang-head", "No language by that name"));
      return mark(0);
    }
    ["", ...COMMON].forEach(language);
    if (all) {
      list.append(el("div", "lang-head", "All languages"));
      ALL_LANGUAGES.forEach((l) => language(l.name));
    } else row(`All ${ALL_LANGUAGES.length} languages…`, () => ((all = true), show(), mark(COMMON.length + 1), rows[at].dom.scrollIntoView({ block: "start" })), "lang-more");
    if (!all) mark(Math.max(0, ["", ...COMMON].indexOf(now)));
  };
  const outside = (e: Event) => !box.contains(e.target as Node) && !anchor.contains(e.target as Node) && finish(false);
  const finish = (back = true) => {
    document.removeEventListener("mousedown", outside, true);
    box.remove();
    close = null;
    if (back) done(); // a click elsewhere goes where it was aimed
  };
  close = () => finish();
  search.addEventListener("input", show);
  box.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") mark(at + 1);
    else if (e.key === "ArrowUp") mark(at - 1);
    else if (e.key === "Enter") rows[at]?.run();
    else if (e.key === "Escape") finish();
    else if (e.key === "Tab") finish();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  document.addEventListener("mousedown", outside, true);
  anchor.after(box);
  // Above when there's no room under it.
  const frame = anchor.closest(".page-scroll")?.getBoundingClientRect();
  if (frame && anchor.getBoundingClientRect().bottom + 330 > frame.bottom && anchor.getBoundingClientRect().top - 330 > frame.top) box.classList.add("above");
  show();
  search.focus({ preventScroll: true });
}
