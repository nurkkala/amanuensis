// This module runs before the app stores are initialized. Only the dedicated
// same-origin tour iframe gets a disposable browser store and a fixture API.
// Never fall through to the author's server for an unrecognized request.
export const trainingFrame =
  typeof window !== "undefined" && window.frameElement?.hasAttribute("data-am-training") === true;

if (trainingFrame) {
  const memory = new Map<string, string>([["am-desk-sidebar", "1"]]);
  const storage: Storage = {
    get length() {
      return memory.size;
    },
    key(i: number) {
      return [...memory.keys()][i] ?? null;
    },
    getItem(k: string) {
      return memory.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      memory.set(k, String(v));
    },
    removeItem(k: string) {
      memory.delete(k);
    },
    clear() {
      memory.clear();
    },
  };
  Object.defineProperty(window, "localStorage", { value: storage });
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.origin !== location.origin) return new Response(null, { status: 403 });
    const { respond } = await import("./fixture");
    init?.signal?.throwIfAborted();
    return respond(url.pathname, init);
  };
  document.documentElement.dataset.training = "true";
}
