import { runLab } from "./codeLab";
self.onmessage = async (e) => {
  try {
    self.postMessage({ results: await runLab(e.data.source, e.data.examples) });
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
