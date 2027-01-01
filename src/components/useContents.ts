import { useEffect, useEffectEvent, useRef, useState } from "react";

const pinKey = "am-contents-pinned";

// A temporary peek belongs to one document. Only a deliberate pin survives a reload.
export function useContents(docId: string | null, focus: boolean) {
  const [desktop] = useState(() => window.matchMedia("(min-width: 901px)"));
  const [wide, setWide] = useState(desktop.matches);
  const [pin, setPin] = useState(() => localStorage.getItem(pinKey) === "1");
  const [hidden, hide] = useState(false);
  const [peek, setPeek] = useState(false);
  const previous = useRef<HTMLElement | null>(null);
  const pinned = !!docId && wide && pin;
  const docked = !focus && !hidden && wide && (pinned || !docId);
  const drawer = !focus && !docked && peek;
  const open = docked || drawer;

  useEffect(() => {
    const resized = () => {
      setWide(desktop.matches);
      setPeek(false);
    };
    desktop.addEventListener("change", resized);
    return () => desktop.removeEventListener("change", resized);
  }, [desktop]);
  useEffect(() => {
    setPeek(false);
  }, [docId, focus]);

  function close() {
    if (docked) hide(true);
    setPeek(false);
    const target = previous.current;
    const button = document.querySelector<HTMLElement>(".contents-toggle");
    (target?.isConnected && !docked ? target : button)?.focus({ preventScroll: true });
  }
  function toggle() {
    if (open) return close();
    previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    hide(false);
    setPeek(!wide || (!!docId && !pin));
  }
  function togglePin() {
    localStorage.setItem(pinKey, pin ? "0" : "1");
    setPin(!pin);
    setPeek(pin);
    hide(false);
  }
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (focus || event.defaultPrevented || document.querySelector('dialog[open],[role="dialog"]')) return;
    const modifier = event.metaKey || event.ctrlKey;
    if (drawer && modifier && ["f", "k", "/"].includes(event.key.toLowerCase())) {
      setPeek(false);
    } else if (modifier && event.key === "\\") {
      event.preventDefault();
      toggle();
    } else if (drawer && event.key === "Escape") {
      event.preventDefault();
      close();
    }
  });
  useEffect(() => {
    function key(event: KeyboardEvent) {
      onKey(event);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return { open, drawer, docked, pinned, canPin: wide && !!docId, togglePin, toggle, close };
}
export type ContentsState = ReturnType<typeof useContents>;
