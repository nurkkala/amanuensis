import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Icon } from "./common";
import "../styles/help.css";

const Manual = lazy(() => import("./Manual"));

export function showTours() {
  window.dispatchEvent(new Event("am-tours"));
}

export function Help({ browse }: { browse?: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  const [guide, setGuide] = useState<"guide" | "theory">();
  const [section, setSection] = useState("");
  useEffect(() => {
    const show = (event: Event) => {
      setSection((event as CustomEvent<string>).detail);
      setGuide("guide");
    };
    const close = () => {
      setGuide(undefined);
      setSection("");
    };
    window.addEventListener("am-guide", show);
    window.addEventListener("am-close-guide", close);
    return () => {
      window.removeEventListener("am-guide", show);
      window.removeEventListener("am-close-guide", close);
    };
  }, []);
  return (
    <>
      <button
        className="icon-btn"
        title="Help"
        aria-label="Help"
        popoverTarget="help-menu"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          Object.assign(menu.current!.style, {
            top: r.bottom + 6 + "px",
            left: Math.max(8, Math.min(innerWidth - 238, r.left)) + "px",
          });
        }}
      >
        <Icon name="question" />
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
          Theory of Operation
        </button>
        {browse && (
          <button
            title="Browse all tools (⌘⇧P)"
            onClick={() => {
              menu.current?.hidePopover();
              browse();
            }}
          >
            Browse all tools <span aria-hidden="true">⌘⇧P</span>
          </button>
        )}
      </div>
      {guide && (
        <Suspense fallback={null}>
          <Manual
            initial={guide}
            section={section}
            close={() => {
              setGuide(undefined);
              setSection("");
            }}
          />
        </Suspense>
      )}
    </>
  );
}
