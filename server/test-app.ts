// For tests: a small app behind the real privacy middleware, on a random local port, with
// the browser's side of an approval.
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express, { type Express } from "express";
import { vi } from "vitest";
import type { Pending } from "../shared/privacy.js";
import { privacy } from "./privacy.js";

export const ASK = { "x-cloud": "ask" };

export async function privateApp(routes: (app: Express) => void, tab = "tab") {
  const app = express();
  app.use(express.json(), privacy);
  routes(app);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown = {}, headers: Record<string, string> = {}, signal?: AbortSignal) =>
    fetch(url + path, { method: "POST", signal, headers: { "content-type": "application/json", "x-tab": tab, ...headers }, body: JSON.stringify(body) });
  const pending = async () => (await (await fetch(`${url}/privacy/pending`, { headers: { "x-tab": tab } })).json()) as Pending | null;
  return {
    post,
    pending,
    /** Wait for the next request for approval, other than `after`. */
    asked: (after?: string) =>
      vi.waitFor(async () => {
        const item = await pending();
        if (!item || item.id === after) throw new Error("Nothing is waiting for approval.");
        return item;
      }, 3000),
    decide: (id: string, allow: boolean) => post("/privacy/decision", { id, allow }),
    close: () => server.close(),
  };
}
