import { useEffect, useRef, useState } from "react";
import { create, type Studio } from "./Production";
import type { runLab } from "../lib/codeLab";
export function CodeLab(s: Studio) {
  const [source, code] = useState("function solve(tasks, workers) {\n  return Math.ceil(tasks / workers);\n}");
  const [examples, test] = useState('[{"args":[10,3],"expected":4},{"args":[8,4],"expected":2}]');
  const worker = useRef<Worker | null>(null);
  const [status, say] = useState("");
  const [results, show] = useState<Awaited<ReturnType<typeof runLab>>>([]);
  useEffect(() => () => worker.current?.terminate(), []);
  function reset() {
    worker.current?.terminate();
    worker.current = null;
    show([]);
    say("");
  }
  function run() {
    worker.current?.terminate();
    const w = new Worker(new URL("../lib/codeLab.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    show([]);
    say("Running…");
    const timer = setTimeout(() => finish("Time limit reached."), 5000);
    function finish(message: string) {
      clearTimeout(timer);
      w.terminate();
      if (worker.current === w) {
        worker.current = null;
        say(message);
      }
    }
    w.onerror = () => finish("Could not run the exercise. Check WebAssembly support.");
    w.onmessage = (e) => {
      show(e.data.results ?? []);
      finish(e.data.error ?? "Finished");
    };
    w.postMessage({ source, examples });
  }
  return (
    <details>
      <summary>Programming lab · JavaScript</summary>
      <p>
        Define a synchronous solve function. Each case runs in a fresh QuickJS environment without host APIs. Use primitive inputs
        and expected outputs.
      </p>
      <textarea
        aria-label="Lab code"
        rows={6}
        value={source}
        onChange={(e) => {
          code(e.target.value);
          reset();
        }}
      />
      <textarea
        aria-label="Test cases"
        rows={4}
        value={examples}
        onChange={(e) => {
          test(e.target.value);
          reset();
        }}
      />
      <button className="btn" onClick={run}>
        Run tests
      </button>
      <button
        className="btn"
        onClick={() => s.run(() => s.save(create("Code", source.split("\n")[0] || "Lab", source, examples)))}
      >
        Save lab
      </button>
      <p role="status">{status}</p>
      {results.map((r, i) => (
        <p key={i}>
          {r.pass ? "Pass" : "Fail"} · solve({JSON.stringify(r.args).slice(1, -1)}) → {r.actual} · expected {String(r.expected)}
        </p>
      ))}
      {s.items
        .filter((i) => i.kind === "Code")
        .map((i) => (
          <button
            key={i.id}
            className="btn"
            onClick={() => {
              code(i.body);
              test(i.source ?? "[]");
              reset();
            }}
          >
            {i.name} · {new Date(i.at).toLocaleString()}
          </button>
        ))}
    </details>
  );
}
