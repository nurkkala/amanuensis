import type { NextFunction, Request, Response } from "express";

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;

/**
 * Why a request must be refused, or null. The server listens only on this machine, but a
 * web page open in the author's browser can still reach it: by pointing its own domain at
 * 127.0.0.1 (which shows in Host), or by plain cross-site requests (Origin, Sec-Fetch-Site).
 */
export function refusal(req: { method: string; path: string; headers: Record<string, string | string[] | undefined> }): string | null {
  const one = (name: string) => {
    const v = req.headers[name];
    return Array.isArray(v) ? v.join(",") : v;
  };
  const host = one("host");
  if (!host || !LOCAL.test(host)) return "Amanuensis only answers at localhost.";
  const origin = one("origin");
  if (origin !== undefined) {
    let from = "";
    try {
      const u = new URL(origin);
      if (/^https?:$/.test(u.protocol)) from = u.host;
    } catch {
      /* "null" and other opaque origins */
    }
    if (from.toLowerCase() !== host.toLowerCase()) return "Requests from other sites aren't allowed.";
  }
  const site = one("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    // Following a link to the app from another page is fine; reaching its API is not.
    const link = req.method === "GET" && one("sec-fetch-mode") === "navigate" && one("sec-fetch-dest") === "document" && !/^\/api(\/|$)/i.test(req.path);
    if (!link) return "Requests from other sites aren't allowed.";
  }
  return null;
}

export function localOnly(req: Request, res: Response, next: NextFunction) {
  const why = refusal(req);
  if (why) res.status(403).json({ error: why });
  else next();
}
