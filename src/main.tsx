import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import App from "./App.tsx"
import { registerSW } from "virtual:pwa-register"

registerSW({ immediate: true })

// Without COOP/COEP headers from the host (e.g. GitHub Pages), the service worker adds them,
// but only to pages it controls: reload once after it takes over so ffmpeg gets its threads.
// The flag stops a loop if the headers still don't take.
if (!crossOriginIsolated && "serviceWorker" in navigator) {
  void navigator.serviceWorker.ready.then(() => {
    if (sessionStorage.getItem("origamify-coi-reload")) return;
    sessionStorage.setItem("origamify-coi-reload", "1");
    location.reload();
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
