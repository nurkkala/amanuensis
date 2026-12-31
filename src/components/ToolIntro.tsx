import { useEffect, useRef, useState } from "react";
import { tools, type CapabilityId } from "../lib/capabilities";
import { discovery, readGuide, tried, watch } from "../lib/discovery";
import { trainingFrame } from "../training/boot";
import "../styles/discovery.css";

export function ToolIntro({ id }: { id: CapabilityId }) {
  return <Intro key={id} id={id} />;
}
function Intro({ id }: { id: CapabilityId }) {
  const item = tools[id];
  const [expand] = useState(() => (discovery.get().opened[id] ?? 0) < 3);
  const recorded = useRef(false);
  useEffect(() => {
    if (!recorded.current) {
      recorded.current = true;
      tried(id);
    }
  }, [id]);
  if (trainingFrame && !window.frameElement?.getAttribute("data-am-training")?.startsWith("quick-")) return null;
  return (
    <details className="tool-intro" data-guide={id} open={expand}>
      <summary>{item.question}</summary>
      <p>{item.description}</p>
      <div>
        <small>{item.access}</small>
        <button type="button" onClick={() => watch(id, true)}>
          Show me how
        </button>
        <button type="button" onClick={() => readGuide(id)}>
          User guide
        </button>
      </div>
    </details>
  );
}
