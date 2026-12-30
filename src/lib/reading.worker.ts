import { analyze, type Chapter } from "./reading";
self.onmessage = (event: MessageEvent<Chapter[]>) => self.postMessage(analyze(event.data));
