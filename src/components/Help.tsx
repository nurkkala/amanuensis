import { lazy, Suspense, useRef, useState } from "react";
import "../styles/help.css";

const Manual = lazy(() => import("./Manual"));

export function showTours() {
  window.dispatchEvent(new Event("am-tours"));
}

export function Help() {
  const menu = useRef<HTMLDivElement>(null);
  const [guide, setGuide] = useState<"guide" | "theory">();
  return (
    <>
      <button
        className="btn btn-small btn-ghost"
        popoverTarget="help-menu"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          Object.assign(menu.current!.style, {
            top: r.bottom + 6 + "px",
            left: Math.max(8, Math.min(innerWidth - 238, r.left)) + "px",
          });
        }}
      >
        Help
      </button>
      <div id="help-menu" popover="auto" ref={menu}>
        <button
          onClick={() => {
            menu.current?.hidePopover();
            setGuide("guide");
          }}
        >
          User guide
        </button>
        <button
          onClick={() => {
            menu.current?.hidePopover();
            showTours();
          }}
        >
          Guided tours
        </button>
        <button
          onClick={() => {
            menu.current?.hidePopover();
            setGuide("theory");
          }}
        >
          Theory of Operation <small>Advanced</small>
        </button>
      </div>
      {guide && (
        <Suspense fallback={null}>
          <Manual initial={guide} close={() => setGuide(undefined)} />
        </Suspense>
      )}
    </>
  );
}
