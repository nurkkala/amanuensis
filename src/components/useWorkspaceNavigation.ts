import type { Editor } from "@tiptap/core";
import type { SelectionBookmark, Transaction } from "@tiptap/pm/state";
import { useLayoutEffect, useRef, useState } from "react";
import { app, type Tab } from "../lib/app";
import { createTrail, workspaceNavigation } from "../lib/navigation";
import { raw, sync } from "../lib/saving";
import { useStore } from "../lib/store";
import { hideMarkdown, showMarkdown } from "./MarkdownView";
import type { CompanionView } from "./Companion";

interface Route {
  tab: Tab;
  markdown: boolean;
  preview: boolean;
  view: CompanionView;
  thread: string;
}
interface Stop extends Route {
  label: string;
  selection: SelectionBookmark;
  top: number;
  offset?: number;
}

function mapStop(stop: Stop, transaction: Transaction) {
  stop.selection = stop.selection.map(transaction.mapping);
  if (stop.view.kind === "investigation") {
    const { target } = stop.view;
    const blocks = target.blocks.map((b) => ({
      from: transaction.mapping.map(b.from, -1),
      to: transaction.mapping.map(b.to, 1),
    }));
    stop.view = { ...stop.view, target: { ...target, blocks } };
  }
}

export function useWorkspaceNavigation(
  editor: Editor,
  id: string,
  view: CompanionView,
  show: (view: CompanionView) => void,
  thread: string,
  begin: (thread: string) => void,
) {
  const tab = useStore(app, (s) => s.tab);
  const preview = useStore(app, (s) => s.preview);
  const markdown = useStore(raw, (s) => s.text !== null);
  const [trail] = useState(() => createTrail<Stop>());
  const last = useRef<Route>({ tab, preview, markdown, view, thread });
  const returning = useRef(false);
  const frame = useRef(0);
  useLayoutEffect(() => {
    const page = editor.view.dom.closest<HTMLElement>(".page-scroll")!;
    function capture(route: Route): Stop {
      const { selection } = editor.state;
      const label = route.markdown
        ? "Markdown"
        : route.preview
          ? "Preview"
          : route.tab !== "write"
            ? route.tab === "scenes"
              ? "Behind the scenes"
              : route.tab
            : route.view.kind === "investigation"
              ? route.view.target.question
              : route.view.kind === "conversation"
                ? document.querySelector(".current-location span")?.textContent || "Write"
                : route.view.kind;
      const offset = editor.view.coordsAtPos(selection.from).top - page.getBoundingClientRect().top;
      return {
        ...route,
        label,
        selection: selection.getBookmark(),
        top: page.scrollTop,
        offset: offset >= 0 && offset < page.clientHeight ? offset : undefined,
      };
    }
    const previous = last.current;
    if (
      !returning.current &&
      tab !== "chat" &&
      previous.tab !== "chat" &&
      sync.id === id &&
      (tab !== previous.tab ||
        preview !== previous.preview ||
        markdown !== previous.markdown ||
        (view !== previous.view &&
          !(view.kind === "graph" && previous.view.kind === "graph" && view.key === previous.view.key)) ||
        thread !== previous.thread)
    ) {
      trail.remember(capture(previous));
    }
    returning.current = false;
    last.current = { tab, preview, markdown, view, thread };
    function remember(event: Event) {
      cancelAnimationFrame(frame.current);
      if (sync.id !== id || app.get().docId !== id) return;
      const stop = capture(last.current);
      const origin = (event as CustomEvent<number | null>).detail;
      if (typeof origin === "number") {
        stop.top = origin;
        stop.offset = undefined;
      }
      trail.remember(stop);
    }
    function map({ transaction }: { transaction: Transaction }) {
      if (transaction.docChanged) trail.map((stop) => mapStop(stop, transaction));
    }
    function publish() {
      const { back, forward } = trail.state.get();
      workspaceNavigation.set({ back, forward });
    }
    const unsubscribe = trail.state.subscribe(publish);
    publish();
    workspaceNavigation.set({
      go(direction) {
        if (sync.id !== id || app.get().docId !== id || app.get().proposal || editor.isDestroyed) return;
        // Commit Markdown changes while the destination bookmark is still
        // in the trail so it follows any edits made in the source view.
        if (markdown) hideMarkdown();
        const stop = trail.travel(direction, capture(last.current));
        if (!stop) return;
        returning.current =
          stop.tab !== tab ||
          stop.view !== view ||
          stop.thread !== thread ||
          stop.preview !== preview ||
          stop.markdown !== markdown;
        const selection = stop.selection.resolve(editor.state.doc);
        editor.view.dispatch(editor.state.tr.setSelection(selection).setMeta("addToHistory", false));
        restoreScroll();
        if (stop.markdown) showMarkdown();
        app.set({ tab: stop.tab, preview: stop.preview });
        show(stop.view);
        begin(stop.thread);
        function restoreScroll() {
          if (editor.isDestroyed || app.get().docId !== id || !stop || selection.$from.doc !== editor.state.doc) return;
          page.scrollTop = stop.top;
          if (stop.offset !== undefined)
            page.scrollTop +=
              editor.view.coordsAtPos(selection.from).top - page.getBoundingClientRect().top - stop.offset;
        }
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(restoreScroll);
      },
    });
    editor.on("transaction", map);
    window.addEventListener("am-leaving-passage", remember);
    return () => {
      unsubscribe();
      editor.off("transaction", map);
      window.removeEventListener("am-leaving-passage", remember);
    };
  }, [editor, id, trail, tab, preview, markdown, view, show, thread, begin]);
  useLayoutEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      workspaceNavigation.set({ back: undefined, forward: undefined, go: () => {} });
    },
    [],
  );
}
