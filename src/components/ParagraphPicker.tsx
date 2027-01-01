// The bar beside a paragraph that selects it, and what can be done with several paragraphs that aren't neighbors.
import { capital, counted, everyOne } from "../../shared/counts";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import type { Node as PMNode } from "@tiptap/pm/model";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { clickPick, deletePicked, picked, setPicks, type Block } from "../editor/picks";
import { PRESETS, presetsFor, selectionMarkdown } from "../lib/amanuensis";
import { api } from "../lib/api";
import { app, docContext, toast } from "../lib/app";
import { keepLabel, type Change } from "../lib/passage";
import { useStore } from "../lib/store";
import { Icon, openDialog, Spinner } from "./common";
import { askAmanuensis } from "./EditorPane";
import { ModelPicker } from "./ModelPicker";
import { Changes, read } from "./PassageChange";

// A heading has its number to click, which selects the section.
const pickable = (n: PMNode | null | undefined) => !!n && n.type.name !== "sectionNote" && n.type.name !== "heading" && !(n.isTextblock && !n.content.size);

export function ParagraphPicker({ editor, pageRef }: { editor: Editor; pageRef: RefObject<HTMLDivElement | null> }) {
  const [at, setAt] = useState<{ index: number; top: number; height: number; left: number } | null>(null);
  const state = useEditorState({
    editor,
    selector: ({ editor }) => {
      const p = picked(editor.state);
      return { picks: p.picks.join(","), apart: p.apart.length, anchor: p.anchor };
    },
  });

  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    let frame = 0;
    const look = (e: MouseEvent) => {
      if (e.buttons || (e.target as HTMLElement).closest?.(".para-pick")) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const prose = editor.view.dom.getBoundingClientRect();
        const hit = e.clientY >= prose.top && e.clientY <= prose.bottom && !(e.target as HTMLElement).closest?.(".proposal, .anno-pop, .bubble") ? editor.view.posAtCoords({ left: prose.left + 8, top: e.clientY }) : null;
        if (!hit) return setAt(null);
        const { doc } = editor.state;
        const index = doc.resolve(hit.inside >= 0 ? hit.inside : hit.pos).index(0);
        let from = 0;
        for (let i = 0; i < index; i++) from += doc.child(i).nodeSize;
        const dom = pickable(doc.maybeChild(index)) ? editor.view.nodeDOM(from) : null;
        if (!(dom instanceof HTMLElement)) return setAt(null);
        const r = dom.getBoundingClientRect();
        const p = page.getBoundingClientRect();
        setAt({ index, top: r.top - p.top, height: r.height, left: prose.left - p.left - 30 });
      });
    };
    const away = () => (cancelAnimationFrame(frame), setAt(null));
    page.addEventListener("mousemove", look);
    page.addEventListener("mouseleave", away);
    editor.on("update", away);
    return () => {
      cancelAnimationFrame(frame);
      page.removeEventListener("mousemove", look);
      page.removeEventListener("mouseleave", away);
      editor.off("update", away);
    };
  }, [editor, pageRef]);

  const on = !!at && state.picks.split(",").includes(String(at.index));
  return (
    <>
      {at && (
        <button
          className={`para-pick ${on ? "on" : ""}`}
          style={{ top: at.top, height: at.height, left: at.left }}
          tabIndex={-1}
          aria-label="Select this paragraph"
          title={"Click to select this paragraph\n⇧-click to select up to here\n⌘-click to add or remove it"}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => clickPick(editor, at.index, { shift: e.shiftKey, add: e.metaKey || e.ctrlKey })}
        />
      )}
      {state.apart > 0 && <PickedBar editor={editor} pageRef={pageRef} picks={state.picks} anchor={state.anchor} count={state.apart} />}
    </>
  );
}

/** How many whole sections were picked, not counting the ones inside them; 0 if there is other text too. */
function sectionsIn(blocks: Block[]): number {
  let [n, level, last] = [0, 0, -2];
  for (const b of blocks) {
    const own = b.node.type.name === "heading" ? (b.node.attrs.level as number) : 0;
    if (own && (b.index !== last + 1 || own <= level)) [n, level] = [n + 1, own];
    else if (b.index !== last + 1) return 0;
    last = b.index;
  }
  return n;
}

/** The toolbar for paragraphs that aren't neighbors, above the one clicked last. */
function PickedBar({ editor, pageRef, picks, anchor, count }: { editor: Editor; pageRef: RefObject<HTMLDivElement | null>; picks: string; anchor: number; count: number }) {
  const mode = useStore(app, (s) => s.meta.mode);
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const { apart } = picked(editor.state);
    const block = apart.find((b) => b.index === anchor) ?? apart[apart.length - 1];
    const dom = block && editor.view.nodeDOM(block.from);
    const page = pageRef.current;
    const toolbar = bar.current;
    if (!(dom instanceof HTMLElement) || !page || !toolbar) return;
    const position = () => {
      const rect = dom.getBoundingClientRect();
      const start = page.getBoundingClientRect().top;
      const visible = page.closest(".page-scroll")?.getBoundingClientRect();
      const above = rect.top - toolbar.offsetHeight - 8;
      const below = rect.bottom + 8;
      const flip = visible && above < visible.top && below + toolbar.offsetHeight <= visible.bottom;
      toolbar.style.top = Math.max(0, (flip ? below : above) - start) + "px";
    };
    position();
    const resize = new ResizeObserver(position);
    resize.observe(toolbar);
    resize.observe(page);
    return () => resize.disconnect();
  }, [editor, pageRef, picks, anchor]);
  const sections = sectionsIn(picked(editor.state).apart);
  const run = (id: string) => rewritePicked(editor, PRESETS.find((p) => p.id === id)!.instruction);
  return (
    <div ref={bar} className="bubble picked-bar" role="toolbar" aria-label="Selected paragraphs" onMouseDown={(e) => e.preventDefault()}>
      <div className="bubble-primary">
        <span className="picked-count">{sections ? capital(counted(sections, "section")) : count === 1 ? "One selected" : capital(counted(count, "paragraph"))}</span>
        <span className="sep" />
        <button className="ai" onClick={() => run("improve")}>
          <Icon name="sparkle" size={14} /> Improve
        </button>
        <button className="ai" onClick={() => askAmanuensis(editor)} title="Ask anything (⌘K)">
          Ask…
        </button>
        <span className="sep" />
        <button onClick={() => void navigator.clipboard.writeText(picked(editor.state).apart.map((b) => selectionMarkdown(editor, b.from, b.to)).join("\n\n")).then(() => toast("Copied"))}>Copy</button>
        <button onClick={() => (deletePicked(editor), toast("Deleted. ⌘Z undoes it."))}>Delete</button>
        <button title="Let them go (Esc)" aria-label="Clear the selection" onClick={() => setPicks(editor, [])}>
          <Icon name="x" size={13} />
        </button>
      </div>
      <div className="bubble-actions bubble-rewrites">
        {presetsFor(mode, (p) => p.needsSelection && !p.place && p.id !== "improve").map((p) => (
          <button key={p.id} onClick={() => run(p.id)}>{p.label}</button>
        ))}
      </div>
    </div>
  );
}

/** Rewrite the picked paragraphs together, then let the author decide on each. */
export function rewritePicked(editor: Editor, instruction: string, initialBackend="") {
  const { doc } = editor.state;
  const { apart } = picked(editor.state);
  if (apart.length) void openDialog({ title: `Rewrite ${everyOne(apart.length, "paragraph")}`, wide: true, body: (close) => <Rewriting initialBackend={initialBackend} editor={editor} doc={doc} blocks={apart} instruction={instruction} close={() => close(null)} /> });
}

function Rewriting({ editor, doc, blocks, instruction, close, initialBackend }: { initialBackend:string; editor: Editor; doc: PMNode; blocks: Block[]; instruction: string; close: () => void }) {
  const [backend, setBackend] = useState(initialBackend);
  const [turn, setTurn] = useState(0);
  const [result, setResult] = useState<{ changes?: Change[]; error?: string } | null>(null);
  const model = useRef(backend);
  model.current = backend;
  useEffect(() => {
    const ctl = new AbortController();
    setResult(null);
    const sectionOf = (b: Block) => {
      for (let i = b.index; i >= 0; i--) if (doc.child(i).type.name === "heading") return doc.child(i).textContent.trim();
      return "";
    };
    const parts = blocks.map((b) => ({ section: sectionOf(b), text: selectionMarkdown(editor, b.from, b.to) }));
    api
      .rewriteParts(docContext(), instruction, parts, ctl.signal, model.current)
      .then((r) => {
        const changes = blocks.flatMap((b, i): Change[] => {
          const text = r.parts.find((p) => p.n === i + 1)?.text.trim();
          const nodes: PMNode[] = [];
          if (text && text !== parts[i].text) read(editor, text)?.forEach((n) => nodes.push(nodes.length ? n : keepLabel(n, b.node)));
          return nodes.length ? [{ from: b.from, to: b.to, nodes, replaces: 1, section: parts[i].section }] : [];
        });
        if (!ctl.signal.aborted) setResult({ changes });
      })
      .catch((err) => !ctl.signal.aborted && setResult({ error: (err as Error).message }));
    return () => ctl.abort();
  }, [editor, doc, blocks, instruction, turn]);

  if (result?.changes?.length) return <Changes editor={editor} doc={doc} changes={result.changes} close={close} />;
  return (
    <>
      <div className="modal-body">
        <p className="muted small">{instruction}</p>
        {!result ? (
          <div className="working">
            <Spinner /> Rewriting…
          </div>
        ) : (
          <>
            {result.error ? <div className="error-box">{result.error}</div> : <p>No changes were suggested for these paragraphs.</p>}
            <ModelPicker role="writer" value={backend} onChange={setBackend} until="you close this window" sends="these paragraphs, and the document's description and outline" compact />
          </>
        )}
      </div>
      <div className="modal-actions modal-foot">
        <button className="btn" onClick={close}>
          Cancel
        </button>
        {result && (
          <button className="btn btn-primary" onClick={() => setTurn(turn + 1)}>
            Try again
          </button>
        )}
      </div>
    </>
  );
}
