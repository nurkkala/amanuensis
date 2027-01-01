import { identity } from "../../shared/privacy";
import type { CapabilityId } from "../lib/capabilities";
import { configuredModels } from "../lib/flowModels";
import { profiles } from "../lib/execution";
import { access, reviewAccess } from "../lib/privacy";
import { backendName } from "../lib/models";
import { app } from "../lib/app";
import { useStore } from "../lib/store";
import { ExecutionBadge } from "./ExecutionBadge";

export function FlowModelAccess({ tool }: { tool: CapabilityId }) {
  const settings = useStore(app, (s) => s.settings);
  const statuses = useStore(app, (s) => s.statuses);
  const { trust, ask } = useStore(access, (s) => s);
  if (profiles[tool].kind === "code") return null;
  const routes = configuredModels(tool, settings, trust);
  return (
    <div className="lf-model-access">
      <h4>Configured model</h4>
      {routes.map(({ role, backend: b, kind }) => {
        const status = statuses.find((s) => s.id === b.id);
        const confirmed = identity(b) === trust;
        return (
          <div key={role}>
            <ExecutionBadge kind={kind} label /> · {role}
            <div>{backendName(b, statuses)}</div>
            {kind === "local" && (
              <small>
                {b.baseUrl}
                <br />
                {status ? (status.ok ? "Reachable · " : "Unavailable · ") : ""}
                {confirmed ? "Confirmed in this tab" : "Confirmation needed"}
              </small>
            )}
            {kind === "cloud" && (
              <small>
                {tool === "private"
                  ? "Separate one-time approval required"
                  : ask
                    ? "Approval required"
                    : "Blocked by Local only"}
              </small>
            )}
            {kind === "demo" && <small>Simulated replies only</small>}
          </div>
        );
      })}
      {!routes.length && <p>{settings ? "Choose a model before using AI." : "Model settings unavailable."}</p>}
      <button type="button" className="lf-link" onClick={reviewAccess}>
        Review model access
      </button>
    </div>
  );
}
