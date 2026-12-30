// Both interfaces edit the same files. Classic remains directly addressable.
export const deskMode = typeof window !== "undefined" && !new URLSearchParams(window.location.search).has("classic");
