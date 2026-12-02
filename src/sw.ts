// Service worker: offline precache (as before) + cross-origin isolation headers.
// Hosts like GitHub Pages can't send COOP/COEP, which multi-threaded ffmpeg needs
// (SharedArrayBuffer). Adding them to every same-origin response here has the same effect,
// after one reload on the first visit (see main.tsx).
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from "workbox-precaching";

// The app tsconfig has DOM types, not service worker ones: declare only what's used.
interface FetchEv extends Event {
  request: Request;
  respondWith(r: Promise<Response>): void;
}
interface SW {
  __WB_MANIFEST: { url: string; revision: string | null }[];
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  addEventListener(type: "fetch", fn: (e: FetchEv) => void): void;
  addEventListener(type: "activate", fn: (e: Event & { waitUntil(p: Promise<unknown>): void }) => void): void;
}
const sw = self as unknown as SW;

function isolate(res: Response) {
  if (res.status === 0) return res; // opaque: can't be rewritten
  const headers = new Headers(res.headers);
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

sw.addEventListener("fetch", (e) => {
  const { request } = e;
  // Chrome quirk: this combination can't be re-fetched.
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") return;
  e.respondWith(
    (async () => (await matchPrecache(request)) ?? (await fetch(request)))().then(isolate),
  );
});

// Registered after our fetch handler on purpose: the first listener to respond wins, and
// Workbox's precache route would otherwise answer without the headers. It still does the
// install-time caching; matchPrecache above reads what it stored.
precacheAndRoute((self as unknown as SW).__WB_MANIFEST); // Workbox injects at this exact text
cleanupOutdatedCaches();
void sw.skipWaiting();
sw.addEventListener("activate", (e) => e.waitUntil(sw.clients.claim()));
