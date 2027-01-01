// What a page of Amanuensis may load: only what its own server sends. Each tab starts in Local
// only and a page can't loosen its policy later, so this holds in every mode. Outside requests
// are made by the server, which asks the author first.
const policy = (script: string, connect: string) =>
  [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval'${script}`,
    `connect-src 'self'${connect}`,
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "frame-src 'self' blob:",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");

export const PAGE_POLICY = policy("", "");

/** For `npm run dev`: Vite puts a script in the page, and tells it of changes over a socket. */
export const DEV_PAGE_POLICY = policy(" 'unsafe-inline'", " ws://localhost:* ws://127.0.0.1:*");
