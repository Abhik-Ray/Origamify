// Pure helpers: no imports, so `formats.check.ts` runs in plain Node.

export type Kind = "image" | "video" | "audio";

export interface Settings {
  quality: number; // 10..100, the simple global knob
  // Per-file detail; null = derived from `quality`.
  imageQuality: number | null; // 10..100, encoder quality
  videoCrf: number | null; // 18..40, x264/vpx CRF (lower = better, bigger)
  audioKbps: number | null; // 64..320; a video's audio track is capped at 128
  targetMB: number | null; // null = off
  imageMaxDim: number | null;
  videoHeight: number | null; // short-side cap: 720 = 1280x720 landscape, 720x1280 portrait
  removeAudio: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 75,
  imageQuality: null,
  videoCrf: null,
  audioKbps: null,
  targetMB: null,
  imageMaxDim: null,
  videoHeight: null,
  removeAudio: false,
};

/** Input extensions we know the browser / ffmpeg can decode. */
export const SUPPORTED: Record<Kind, string[]> = {
  image: ["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"],
  video: ["mp4", "mov", "webm", "mkv", "avi"],
  audio: ["mp3", "wav", "m4a", "ogg", "flac", "aac"],
};

export const ACCEPT = Object.values(SUPPORTED)
  .flat()
  .map((e) => `.${e}`)
  .join(",");

// Output formats. First entry is the fallback when the original format isn't listed.
export const FORMATS: Record<Kind, string[]> = {
  image: ["webp", "jpeg", "png", "avif"],
  video: ["mp4", "webm"],
  audio: ["mp3", "m4a", "ogg"],
};

export const MIME: Record<string, string> = {
  webp: "image/webp", jpeg: "image/jpeg", png: "image/png", avif: "image/avif",
  mp4: "video/mp4", webm: "video/webm",
  mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg",
};

export function extOf(name: string) {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return "";
  const ext = name.slice(dot + 1).toLowerCase();
  return ext === "jpg" ? "jpeg" : ext;
}

/** Extension first (MIME is often empty for mkv/flac), MIME as fallback. */
export function kindOf(file: { name: string; type: string }): Kind | null {
  const raw = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();
  for (const k of Object.keys(SUPPORTED) as Kind[]) {
    if (file.name.includes(".") && SUPPORTED[k].includes(raw)) return k;
  }
  if (file.type === "image/svg+xml") return null;
  for (const k of Object.keys(SUPPORTED) as Kind[]) {
    if (file.type.startsWith(`${k}/`)) return k;
  }
  return null;
}

/** Default output: keep the original format when we can write it. */
export function defaultFormat(file: { name: string; type: string }) {
  const kind = kindOf(file);
  if (!kind) return "";
  const ext = extOf(file.name);
  return FORMATS[kind].includes(ext) ? ext : FORMATS[kind][0];
}

export function renameExt(name: string, ext: string) {
  const dot = name.lastIndexOf(".");
  return `${dot > 0 ? name.slice(0, dot) : name}.${ext === "jpeg" ? "jpg" : ext}`;
}

const lerp = (q: number, a: number, b: number) =>
  a + ((Math.min(Math.max(q, 10), 100) - 10) / 90) * (b - a);

/** Quality 10..100 → x264/vpx CRF 40..18 (lower CRF = better). */
export const crfFor = (q: number) => Math.round(lerp(q, 40, 18));

/** Quality 10..100 → audio bitrate 64..256 kbps. */
export const audioKbpsFor = (q: number) => Math.round(lerp(q, 64, 256));

/** Effective encoder params: the per-file detail if set, else derived from quality. */
export const imageQualityOf = (s: Settings) => s.imageQuality ?? s.quality;
export const videoCrfOf = (s: Settings) => s.videoCrf ?? crfFor(s.quality);
export const audioKbpsOf = (s: Settings) => s.audioKbps ?? audioKbpsFor(s.quality);

/** Video bitrate (kbps) that fits `targetBytes` over `durationSec`, leaving room for audio. */
export function bitrateFor(targetBytes: number, durationSec: number, audioKbps: number) {
  const totalKbps = (targetBytes * 8 * 0.95) / durationSec / 1000; // 5% container overhead
  return Math.max(100, Math.floor(totalKbps - audioKbps));
}

/** Audio-only bitrate (kbps) that fits `targetBytes`, clamped to what encoders accept. */
export function audioBitrateFor(targetBytes: number, durationSec: number) {
  const kbps = (targetBytes * 8 * 0.95) / durationSec / 1000;
  return Math.min(320, Math.max(32, Math.floor(kbps)));
}

/** Fit (w,h) inside a max×max box, never upscaling. */
export function fitWithin(w: number, h: number, max: number | null) {
  if (!max || (w <= max && h <= max)) return { w, h };
  const s = max / Math.max(w, h);
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** Make names unique for a ZIP: a.jpg, a (1).jpg, a (2).jpg. */
export function uniqueNames(names: string[]) {
  const seen = new Set<string>();
  return names.map((n) => {
    let out = n;
    const dot = n.lastIndexOf(".");
    const [base, ext] = dot > 0 ? [n.slice(0, dot), n.slice(dot)] : [n, ""];
    for (let i = 1; seen.has(out.toLowerCase()); i++) out = `${base} (${i})${ext}`;
    seen.add(out.toLowerCase());
    return out;
  });
}

export const fileKey = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;

// ---------- guesstimates ----------

export interface VideoInfo {
  width: number;
  height: number;
  fps: number;
  duration: number; // seconds
}

export type Preset = "veryfast" | "superfast" | "ultrafast";

/** How a video will be encoded. `height` is a short-side cap (null = keep). */
export interface Plan {
  preset: Preset;
  fps: number | null;
  height: number | null;
}

// Relative x264 encode time vs veryfast (rough, measured on wasm).
const PRESET_FACTOR: Record<Preset, number> = { veryfast: 1, superfast: 0.7, ultrafast: 0.45 };
// Share of time spent decoding the input, which output settings don't reduce.
const DECODE_SHARE = 0.3;

/** Parse width/height/fps/duration from ffmpeg's probe log. */
export function parseVideoInfo(log: string): VideoInfo | null {
  const d = log.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const v = log.match(/Video:.*?\b(\d{2,5})x(\d{2,5})\b.*?([\d.]+) fps/);
  if (!d || !v) return null;
  const duration = +d[1] * 3600 + +d[2] * 60 + +d[3];
  return duration > 0 ? { width: +v[1], height: +v[2], fps: +v[3], duration } : null;
}

/** Short side after applying a short-side cap (never upscales). */
const shortSide = (info: VideoInfo, cap: number | null) =>
  Math.min(info.width, info.height, cap ?? Infinity);

/**
 * Seconds to encode with `plan`, given device throughput `mpxPerSec`
 * (megapixels of input video processed per second at veryfast, full size).
 */
export function estimateSeconds(info: VideoInfo, plan: Plan, mpxPerSec: number) {
  const short = Math.min(info.width, info.height);
  const pxRatio = (shortSide(info, plan.height) / short) ** 2;
  const fpsRatio = plan.fps ? Math.min(1, plan.fps / info.fps) : 1;
  const base = (info.duration * info.fps * info.width * info.height) / (mpxPerSec * 1e6);
  return base * (DECODE_SHARE + (1 - DECODE_SHARE) * pxRatio * fpsRatio * PRESET_FACTOR[plan.preset]);
}

// shortcut: one bits-per-pixel curve for all content (real bitrate varies ~5x with motion/detail);
// upgrade to a quick sample encode if the size guesses are too far off.
const BPP_AT_CRF23 = 0.08;

/** Rough output bytes for a CRF encode with `plan` (video + audio). */
export function estimateBytes(info: VideoInfo, plan: Plan, crf: number, audioKbps: number) {
  const scale = shortSide(info, plan.height) / Math.min(info.width, info.height);
  const fps = plan.fps ? Math.min(plan.fps, info.fps) : info.fps;
  const videoBps = info.width * info.height * scale ** 2 * fps * BPP_AT_CRF23 * 2 ** ((23 - crf) / 6);
  return ((videoBps + audioKbps * 1000) / 8) * info.duration;
}

/** Guessed encode time and output size for a video with these settings. */
export interface Guess {
  plan: Plan;
  seconds: number;
  bytes: number;
}

/** Size from the fixed CRF curve alone, before the correction learned from real runs. */
export function rawVideoBytes(info: VideoInfo, s: Settings) {
  const plan: Plan = { preset: "veryfast", fps: null, height: s.videoHeight };
  return estimateBytes(info, plan, videoCrfOf(s), s.removeAudio ? 0 : Math.min(128, audioKbpsOf(s)));
}

/** `sizeFactor`: learned real/raw size ratio for this user's videos (1 = untrained curve). */
export function guessVideo(info: VideoInfo, s: Settings, mpxPerSec: number, sizeFactor = 1): Guess {
  const plan: Plan = { preset: "veryfast", fps: null, height: s.videoHeight };
  // With a max size the bitrate cap holds it there (roughly), whatever quality would give.
  const cap = s.targetMB ? s.targetMB * 1024 * 1024 : Infinity;
  return {
    plan,
    seconds: estimateSeconds(info, plan, mpxPerSec),
    bytes: Math.min(rawVideoBytes(info, s) * sizeFactor, cap),
  };
}

/** 45 → "45 s", 400 → "6 min 40 s", 4000 → "1 h 7 min". */
export function formatSeconds(sec: number) {
  const s = Math.max(1, Math.round(sec));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 && m < 10 ? `${m} min ${s % 60} s` : `${Math.round(s / 60)} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
