import { useEffect, useState } from "react";
import type { Desk } from "../../shared/workshop";
import { deskFor } from "../lib/workspace";

// undefined while loading, null if the project cannot be read. Callers can
// still use the open manuscript as long as they label the narrower scope.
export function useDesk(id: string) {
  const [data, set] = useState<Desk | null>();
  useEffect(() => {
    let serial = 0;
    function refresh() {
      const ticket = ++serial;
      deskFor(id, true)
        .then((d) => {
          if (ticket === serial) set(d);
        })
        .catch(() => {
          if (ticket === serial) set(null);
        });
    }
    refresh();
    window.addEventListener("am-trace-update", refresh);
    return () => {
      serial++;
      window.removeEventListener("am-trace-update", refresh);
    };
  }, [id]);
  return data;
}
