// Opt-in while the new workspace and the original UI coexist.
export const deskMode = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("desk");
