import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";

import "../excalidraw-app/sentry";

import { count } from "./count";
import { SharedDrawing } from "./drive/SharedDrawing";
import ExcalidrawApp from "./App";

// the entry's JavaScript and CSS loaded and ran (`scripts/stats/perf.mjs`)
performance.mark("excalidraw:app-start");

window.__EXCALIDRAW_SHA__ = import.meta.env.VITE_APP_GIT_SHA;
const rootElement = document.getElementById("root")!;
const root = createRoot(rootElement);
registerSW();
count(rootElement.ownerDocument.defaultView!, "pageview");
const params = new URLSearchParams(rootElement.ownerDocument.location.search);
root.render(
  <StrictMode>
    {params.has("drawing") ? (
      <SharedDrawing params={params} />
    ) : (
      <ExcalidrawApp />
    )}
  </StrictMode>,
);
