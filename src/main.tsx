import "./training/boot";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/newsreader/opsz-italic.css";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "katex/dist/katex.min.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import "./styles/safety.css";
import "./styles/sources.css";
import "./styles/export.css";
import "./styles/scholarship.css";
import "./styles/checks.css";
import "./styles/fidelity.css";
import "./styles/authoring.css";
import "./styles/studio.css";
import "./styles/rewrite.css";
import "./styles/usage.css";
import "./styles/source.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Handy for debugging from the browser console in development.
if (import.meta.env.DEV) {
  void Promise.all([import("./lib/app"), import("./lib/amanuensis"), import("./lib/saving")]).then(([a, am, sv]) => {
    (window as unknown as Record<string, unknown>).__am = { ...a, ...am, ...sv };
  });
}
