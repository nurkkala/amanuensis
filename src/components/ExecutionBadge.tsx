import type { Execution } from "../lib/execution";
import { Icon } from "./common";

const icons: Record<Execution, string> = {
  code: "gear",
  local: "chip",
  cloud: "cloud",
  web: "globe",
  demo: "flask",
  unknown: "question",
  optional: "sparkle",
  ai: "sparkle",
  answer: "chat",
  research: "orbit",
  pending: "history",
};
export const meanings: Record<Execution, string> = {
  code: "Local code",
  local: "Local AI",
  cloud: "Cloud AI",
  web: "Web lookup",
  demo: "Demo",
  unknown: "Unknown",
  optional: "Optional AI",
  ai: "AI task",
  answer: "AI output",
  research: "AI and web",
  pending: "Pending",
};
export function ExecutionBadge({ kind, label = false }: { kind: Execution; label?: boolean }) {
  return (
    <i
      className={"lf-badge lf-badge-" + kind}
      title={meanings[kind]}
      role={label ? undefined : "img"}
      aria-label={label ? undefined : meanings[kind]}
    >
      <Icon name={icons[kind]} size={16} />
      {label && meanings[kind]}
    </i>
  );
}
