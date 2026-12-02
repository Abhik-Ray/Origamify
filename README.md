# Origamify

Fold down on file sizes — a file compressor that runs entirely in your browser. Files never leave your device, and once installed it works offline.

## What it does

| Type   | Inputs                                   | Outputs              | Engine |
|--------|------------------------------------------|----------------------|--------|
| Images | jpg, png, webp, gif, bmp, avif           | WebP, JPEG, PNG, AVIF | Canvas; AVIF via `@jsquash/avif` |
| Video  | mp4, mov, webm, mkv, avi                 | MP4 (H.264), WebM (VP8) | ffmpeg.wasm |
| Audio  | mp3, wav, m4a, ogg, flac, aac            | MP3, M4A (AAC), OGG (Vorbis) | ffmpeg.wasm |

- Per-file output format, plus "All images/videos/audio →" to set them in bulk
- **Global settings** (not saved: they reset on reload): quality slider, max file size (best effort), image max dimensions, video resolution (1080p/720p/480p/360p, never upscales), remove audio
- **Guesstimates**: each video shows a rough time and output size before you start (one quick device speed test, cached, refined after every real run), "about 2 min left" while running, and elapsed / estimated total for the whole job
- Resolution presets cap the *shorter* side, so 720p of a portrait phone video is 720×1280
- **Per-file settings**: any file can override the global ones (sliders icon on its row), including the real encoder knobs: image quality, video CRF, audio bitrate. Only changed fields are stored, so later global edits still apply to the rest
- Paper (light) / Ink (dark) / System themes
- Drag and drop, remove files, cancel a running job
- Per-file and overall progress, total savings, download all as ZIP
- Same format, nothing to resize, and no gain → you get the original back; a format change, resize or audio removal is always kept
- Image metadata (EXIF) is dropped on re-encode

## Develop

```sh
pnpm install
pnpm dev                                         # http://localhost:5173
pnpm build && pnpm preview                       # production build + service worker
node --experimental-strip-types src/lib/formats.check.ts   # self-check for the pure helpers
```

Code map: `src/lib/formats.ts` (pure rules and math), `src/lib/engine.ts` (ffmpeg + canvas/AVIF encoding), `src/hooks/useCompress.ts` (job state, cancel, progress), `src/app/` (UI).

## Deploying

- **GitHub Pages**: `.github/workflows/deploy.yml` builds and deploys on every push to `main`. Enable it once under Settings → Pages → Source: GitHub Actions. The site is served from `/<repo>/`, so the workflow sets `BASE_PATH`.
- Multi-threaded ffmpeg needs `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (already set for `dev` and `preview`). Hosts that can't send headers, like GitHub Pages, are covered by the service worker (`src/sw.ts`), which adds them to every response; the page reloads itself once on the first visit so they take effect. If neither applies, it falls back to the slower single-thread core.
- The ffmpeg cores are self-hosted and precached by the service worker: about 70 MB downloads in the background on the first visit.
