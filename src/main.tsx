import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/newsreader/opsz-italic.css";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "katex/dist/katex.min.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Handy for debugging from the browser console in development.
if (import.meta.env.DEV) {
  void Promise.all([import("./lib/app"), import("./lib/amanuensis")]).then(([a, am]) => {
    (window as unknown as Record<string, unknown>).__am = { ...a, ...am };
  });
}
