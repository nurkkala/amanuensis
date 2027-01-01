import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { DEV_PAGE_POLICY } from "./shared/page-policy";

// AMANUENSIS_API points the dev editor at another server, e.g. a scratch instance for testing.
const api = process.env.AMANUENSIS_API ?? "http://localhost:8787";

export default defineConfig({
  worker: { format:"es" },
  plugins: [react()],
  server: {
    port: 5173,
    headers: { "Content-Security-Policy": DEV_PAGE_POLICY },
    proxy: { "/api": { target: api, changeOrigin: false } },
  },
});
