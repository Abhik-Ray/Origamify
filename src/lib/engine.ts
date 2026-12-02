import { FFmpeg, type FFFSType } from "@ffmpeg/ffmpeg";
// Self-hosted cores so the app works offline (PWA precaches them).
import stCoreURL from "@ffmpeg/core?url";
import stWasmURL from "@ffmpeg/core/wasm?url";
import mtCoreURL from "@ffmpeg/core-mt?url";
import mtWasmURL from "@ffmpeg/core-mt/wasm?url";
import mtWorkerURL from "@ffmpeg/core-mt/worker?url&no-inline";
import {
  audioBitrateFor, audioKbpsOf, bitrateFor, fitWithin, imageQualityOf, videoCrfOf, MIME, parseVideoInfo,
  type Plan, type Settings, type VideoInfo,
} from "@/lib/formats";

export class CancelledError extends Error {
  constructor() {
    super("Cancelled");
  }
}

export interface Output {
  blob: Blob;
  missedTarget?: boolean;
  /** Dimensions/streams were changed on request, so the original is not an acceptable fallback. */
  transformed?: boolean;
  /** Wall time of the encode itself (for learning device speed). */
  encodeSeconds?: number;
}

// ---------- ffmpeg ----------

// The mt core hangs when ffmpeg spawns more threads than its pthread pool holds; cap them.
const THREADS = String(Math.min(4, navigator.hardwareConcurrency || 1));
const T = ["-threads", THREADS];
// ffmpeg logs several lines a second while working; this much silence means it is stuck.
const STALL_MS = 60_000;
// The probe reads only the header and normally finishes in under a second. The mt core
// hangs right here on some real phone videos (seen: 1080x1920 60fps H.264 .mov), so give
// up fast and fall back to the single-thread core instead of waiting a full minute.
const PROBE_STALL_MS = 15_000;
const LOAD_MS = 45_000; // engine download is precached; loading normally takes a few seconds
const IO_MS = 60_000; // mounting the input / reading the output

// localStorage.setItem("origamify-debug", "1") to log every step and ffmpeg line to the console.
const DEBUG = (() => {
  try {
    return localStorage.getItem("origamify-debug") === "1";
  } catch {
    return false;
  }
})();
const dbg = (...a: unknown[]) => DEBUG && console.debug("[origamify]", ...a);

type Mode = "mt" | "st";
let ffmpegPromise: Promise<FFmpeg> | null = null;
let current: FFmpeg | null = null;
let mode: Mode | null = null;
let recentLog: string[] = []; // last ffmpeg lines, to explain failures

/** A step hung (engine load, mount, or ffmpeg itself went silent). */
class StallError extends Error {}

/** Reject with StallError(message) if `p` takes longer than `ms`, killing the engine. */
function withTimeout<T>(p: Promise<T>, ms: number, message: string, kill = cancelFFmpeg): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        kill();
        reject(new StallError(message));
      }, ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** The most useful recent ffmpeg line, e.g. "Invalid data found when processing input". */
function lastErrorLine() {
  return [...recentLog].reverse().find((l) => /error|invalid|unsupported|not found|failed/i.test(l));
}

async function loadFFmpeg(single: boolean): Promise<[FFmpeg, Mode]> {
  const fresh = () => {
    const ff = new FFmpeg();
    ff.on("log", ({ message }) => {
      recentLog.push(message);
      if (recentLog.length > 30) recentLog.shift();
      dbg("ffmpeg:", message);
    });
    current = ff; // so a timeout's cancelFFmpeg() can terminate it
    return ff;
  };
  // Multi-threaded core needs SharedArrayBuffer, i.e. COOP/COEP headers.
  if (!single && crossOriginIsolated) {
    const ff = fresh();
    try {
      dbg("loading multi-threaded core");
      await withTimeout(
        ff.load({ coreURL: mtCoreURL, wasmURL: mtWasmURL, workerURL: mtWorkerURL }),
        LOAD_MS,
        "multi-threaded engine did not start",
        () => ff.terminate(), // only this instance; we're about to fall back
      );
      return [ff, "mt"];
    } catch (e) {
      console.warn("Multi-threaded ffmpeg failed to load, using single-thread", e);
      ff.terminate();
    }
  }
  const ff = fresh();
  dbg("loading single-thread core");
  await withTimeout(
    ff.load({ coreURL: stCoreURL, wasmURL: stWasmURL }),
    LOAD_MS,
    "Couldn't start the video engine (it took too long to load). Try reloading the page.",
    () => ff.terminate(),
  );
  return [ff, "st"];
}

/**
 * `single` forces the single-thread core: slower, but its memory grows to 2 GB,
 * while the mt core is fixed at 1 GB (shared memory cannot grow).
 */
function getFFmpeg(single = false) {
  if (single && mode === "mt") cancelFFmpeg();
  ffmpegPromise ??= loadFFmpeg(single)
    .then(([ff, m]) => {
      current = ff;
      mode = m;
      dbg("engine ready:", m);
      return ff;
    })
    .catch((e) => {
      ffmpegPromise = null; // allow retry
      throw e;
    });
  return ffmpegPromise;
}

/** Kill the running ffmpeg job. The next job reloads the (cached) core. */
export function cancelFFmpeg() {
  current?.terminate();
  current = null;
  mode = null;
  ffmpegPromise = null;
}

/** exec() that gives up (terminates ffmpeg, throws StallError) after STALL_MS of silence. */
async function execWatched(ff: FFmpeg, args: string[], stallMs = STALL_MS) {
  dbg("exec", args.join(" "));
  let last = Date.now();
  let stalled = false;
  const bump = () => (last = Date.now());
  ff.on("log", bump);
  ff.on("progress", bump);
  const timer = setInterval(() => {
    if (Date.now() - last > stallMs) {
      stalled = true;
      cancelFFmpeg(); // rejects the pending exec
    }
  }, 2000);
  try {
    return await ff.exec(args);
  } catch (e) {
    throw stalled ? new StallError("ffmpeg stopped responding") : e;
  } finally {
    clearInterval(timer);
    ff.off("log", bump);
    ff.off("progress", bump);
  }
}

/** Duration in seconds from ffmpeg's own "Duration: hh:mm:ss.xx" log line. */
async function probeDuration(ff: FFmpeg, input: string) {
  let duration: number | null = null;
  const onLog = ({ message }: { message: string }) => {
    const m = message.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (m) duration = +m[1] * 3600 + +m[2] * 60 + +m[3];
  };
  ff.on("log", onLog);
  try {
    // Decode nothing to a null sink: exits cleanly. A bare `-i input` aborts, which wedges the mt core.
    await execWatched(ff, ["-hide_banner", ...T, "-i", input, "-t", "0", "-f", "null", "-"], PROBE_STALL_MS);
  } finally {
    ff.off("log", onLog);
  }
  return duration && duration > 0 ? (duration as number) : null;
}

function buildArgs(
  kind: "video" | "audio",
  ext: string,
  s: Settings,
  duration: number | null,
  plan: Plan | undefined,
) {
  const target = s.targetMB ? s.targetMB * 1024 * 1024 : null;
  const args: string[] = [];
  if (kind === "video") {
    const audioKbps = s.removeAudio ? 0 : Math.min(128, audioKbpsOf(s));
    if (ext === "webm") {
      // vp8 speed knob: cpu-used 8 ≈ veryfast; 16 is its fastest
      args.push("-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", plan && plan.preset !== "veryfast" ? "16" : "8");
    } else args.push("-c:v", "libx264", "-preset", plan?.preset ?? "veryfast");
    if (target && duration) {
      const v = bitrateFor(target, duration, audioKbps);
      args.push("-b:v", `${v}k`, "-maxrate", `${v}k`, "-bufsize", `${v * 2}k`);
    } else {
      args.push("-crf", String(videoCrfOf(s)));
      if (ext === "webm") args.push("-b:v", "4M"); // vp8 CRF needs a bitrate ceiling
    }
    const cap = plan ? plan.height : s.videoHeight;
    if (cap) {
      // Cap the SHORT side (720p portrait = 720x1280). Never upscale; keep dims even.
      const even = (e: string) => `trunc(${e}/2)*2`;
      args.push(
        "-vf",
        `scale='if(gte(iw,ih),-2,${even(`min(iw,${cap})`)})':'if(gte(iw,ih),${even(`min(ih,${cap})`)},-2)'`,
      );
    }
    if (plan?.fps) args.push("-r", String(plan.fps));
    if (s.removeAudio) args.push("-an");
    else args.push("-c:a", ext === "webm" ? "libvorbis" : "aac", "-b:a", `${audioKbps}k`);
  } else {
    const kbps = target && duration ? audioBitrateFor(target, duration) : audioKbpsOf(s);
    const codec = { mp3: "libmp3lame", m4a: "aac", ogg: "libvorbis" }[ext] ?? "aac";
    args.push("-vn", "-c:a", codec, "-b:a", `${kbps}k`);
  }
  return args;
}

/** One attempt on one engine instance. */
async function runMedia(
  ff: FFmpeg,
  file: File,
  kind: "video" | "audio",
  ext: string,
  s: Settings,
  plan: Plan | undefined,
  onProgress: (p: number) => void,
): Promise<Output> {
  const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  // Mount the File instead of copying it in: ffmpeg reads it on demand, so a
  // 400 MB input isn't duplicated in memory (WORKERFS reads via FileReaderSync).
  const dir = `/in_${id}`;
  const input = `${dir}/${file.name}`;
  const output = `out_${id}.${ext}`;
  recentLog = [];
  dbg("mounting", file.name, file.size, "bytes");
  await withTimeout(
    ff.createDir(dir).then(() => ff.mount("WORKERFS" as FFFSType, { files: [file] }, dir)),
    IO_MS,
    "Couldn't open the file",
  );
  try {
    const duration = await probeDuration(ff, input);
    const target = s.targetMB ? s.targetMB * 1024 * 1024 : null;

    const onProg = ({ progress, time }: { progress: number; time: number }) => {
      // `time` is microseconds; ffmpeg's own `progress` is unreliable for some inputs
      const p = duration ? time / 1e6 / duration : progress;
      if (Number.isFinite(p)) onProgress(Math.min(Math.max(p, 0), 1));
    };
    ff.on("progress", onProg);
    let code: number;
    const started = performance.now();
    try {
      code = await execWatched(ff, [
        "-hide_banner", ...T, "-i", input, ...buildArgs(kind, ext, s, duration, plan), ...T, output,
      ]);
    } finally {
      ff.off("progress", onProg);
    }
    if (code !== 0) {
      const why = lastErrorLine()?.replace(`${input}: `, "").trim(); // drop our internal path
      throw new Error(`Couldn't process this file${why ? `: ${why}` : ""}`);
    }
    const data = (await withTimeout(ff.readFile(output), IO_MS, "Couldn't read the result")) as Uint8Array;
    const blob = new Blob([data.slice()], { type: MIME[ext] });
    return {
      blob,
      missedTarget: (!!target && !duration) || (!!target && blob.size > target * 1.1),
      transformed: kind === "video" && (!!(plan ? plan.height || plan.fps : s.videoHeight) || s.removeAudio),
      encodeSeconds: (performance.now() - started) / 1000,
    };
  } finally {
    // after terminate() the instance is dead; nothing to clean up
    if (current === ff) {
      await ff.deleteFile(output).catch(() => {});
      await ff.unmount(dir).catch(() => {});
      await ff.deleteDir(dir).catch(() => {});
    }
  }
}

export async function compressMedia(
  file: File,
  kind: "video" | "audio",
  ext: string,
  s: Settings,
  plan: Plan | undefined,
  onProgress: (p: number) => void,
  isCancelled: () => boolean,
): Promise<Output> {
  const attempt = async (single: boolean) => {
    const ff = await getFFmpeg(single);
    return { ff, usedMT: mode === "mt", out: runMedia(ff, file, kind, ext, s, plan, onProgress) };
  };
  let usedMT = false;
  try {
    const a = await attempt(false);
    usedMT = a.usedMT;
    return await a.out;
  } catch (e) {
    if (isCancelled()) throw new CancelledError();
    dbg("attempt failed", e);
    // The mt core has a fixed 1 GB heap; big or high-resolution files can exhaust it
    // and hang a worker. Retry once on the single-thread core, which can grow to 2 GB.
    if (usedMT && (e instanceof StallError || !current)) {
      console.warn("ffmpeg (multi-threaded) failed; retrying single-threaded", e);
      onProgress(0);
      try {
        return await (await attempt(true)).out;
      } catch (e2) {
        if (isCancelled()) throw new CancelledError();
        throw friendly(e2);
      }
    }
    throw friendly(e);
  }
}

/** Turn engine failures into messages a person can act on. */
function friendly(e: unknown): Error {
  if (e instanceof StallError && e.message === "ffmpeg stopped responding")
    return new Error("Ran out of memory: this file is too large or high-resolution to process in the browser");
  if (e instanceof Error) return e;
  return new Error(String(e));
}

// ---------- estimates: a separate single-thread engine ----------
// Probing/benchmarking runs on its own st instance so it never waits behind (or wedges)
// a running compression, and avoids the mt core's hang on some phone videos.

let auxPromise: Promise<FFmpeg> | null = null;
let auxQueue: Promise<unknown> = Promise.resolve();

function getAux() {
  auxPromise ??= (async () => {
    const ff = new FFmpeg();
    await withTimeout(ff.load({ coreURL: stCoreURL, wasmURL: stWasmURL }), LOAD_MS, "estimator did not start", () =>
      ff.terminate(),
    );
    return ff;
  })().catch((e) => {
    auxPromise = null;
    throw e;
  });
  return auxPromise;
}

/** Run jobs on the aux engine one at a time; a hung job kills and resets it. */
function onAux<R>(ms: number, fn: (ff: FFmpeg) => Promise<R>): Promise<R> {
  const run = auxQueue.then(async () => {
    const ff = await getAux();
    return withTimeout(fn(ff), ms, "estimate timed out", () => {
      ff.terminate();
      auxPromise = null;
    });
  });
  auxQueue = run.catch(() => {});
  return run;
}

/** Width/height/fps/duration of a video, read from its header. */
export function probeInfo(file: File): Promise<VideoInfo | null> {
  return onAux(30_000, async (ff) => {
    const dir = `/p_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const lines: string[] = [];
    const onLog = ({ message }: { message: string }) => lines.push(message);
    await ff.createDir(dir);
    await ff.mount("WORKERFS" as FFFSType, { files: [file] }, dir);
    ff.on("log", onLog);
    try {
      await ff.exec(["-hide_banner", "-i", `${dir}/${file.name}`, "-t", "0", "-f", "null", "-"]);
    } finally {
      ff.off("log", onLog);
      await ff.unmount(dir).catch(() => {});
      await ff.deleteDir(dir).catch(() => {});
    }
    const info = parseVideoInfo(lines.join("\n"));
    dbg("probe", file.name, info);
    return info;
  });
}

/** Device speed in Mpx/s: encode 2 s of synthetic 720p at veryfast and time it. */
export function benchmarkSpeed(): Promise<number> {
  return onAux(60_000, async (ff) => {
    const [w, h, fps, secs] = [1280, 720, 30, 2];
    const t0 = performance.now();
    const code = await ff.exec([
      "-hide_banner", "-f", "lavfi", "-i", `testsrc2=size=${w}x${h}:rate=${fps}`, "-t", String(secs),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-f", "null", "-",
    ]);
    if (code !== 0) throw new Error("benchmark failed");
    const raw = (w * h * fps * secs) / ((performance.now() - t0) / 1000) / 1e6;
    // A synthetic pattern is cheaper than decoding real camera footage; start pessimistic.
    // Real runs then correct it (speed.ts learnSpeed).
    const mpx = raw * 0.6;
    dbg("benchmark", raw.toFixed(1), "Mpx/s raw →", mpx.toFixed(1));
    return mpx;
  });
}

// ---------- images ----------

async function encodeImage(bitmap: ImageBitmap, ext: string, w: number, h: number, q: number) {
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d")!;
  if (ext === "jpeg") {
    ctx.fillStyle = "#fff"; // JPEG has no alpha; avoid black backgrounds
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  if (ext === "avif") {
    // Browsers don't reliably encode AVIF from canvas (Chrome silently returns PNG).
    const { default: encode } = await import("@jsquash/avif/encode");
    const buf = await encode(ctx.getImageData(0, 0, w, h), {
      quality: Math.round(q * 100),
      speed: 8,
    });
    return new Blob([buf], { type: MIME.avif });
  }
  return canvas.convertToBlob({ type: MIME[ext], quality: q });
}

export async function compressImage(
  file: File,
  ext: string,
  s: Settings,
  isCancelled: () => boolean,
): Promise<Output> {
  const bitmap = await createImageBitmap(file);
  try {
    let { w, h } = fitWithin(bitmap.width, bitmap.height, s.imageMaxDim);
    const q = imageQualityOf(s) / 100;
    const transformed = w !== bitmap.width || h !== bitmap.height;
    if (!s.targetMB) return { blob: await encodeImage(bitmap, ext, w, h, q), transformed };

    const target = s.targetMB * 1024 * 1024;
    const steps = ext === "avif" ? 4 : 6;
    let smallest: Blob | null = null;
    const check = (b: Blob) => {
      if (isCancelled()) throw new CancelledError();
      if (!smallest || b.size < smallest.size) smallest = b;
      return b.size <= target;
    };

    for (let shrink = 0; shrink <= 5; shrink++) {
      const top = await encodeImage(bitmap, ext, w, h, q);
      if (check(top)) return { blob: top, transformed: transformed || shrink > 0 };
      if (ext !== "png") {
        // binary search the highest quality that fits
        let lo = 0.1, hi = q, best: Blob | null = null;
        for (let i = 0; i < steps; i++) {
          const mid = (lo + hi) / 2;
          const b = await encodeImage(bitmap, ext, w, h, mid);
          if (check(b)) { best = b; lo = mid; } else hi = mid;
        }
        if (best) return { blob: best, transformed: transformed || shrink > 0 };
      }
      // still too big at minimum quality → scale down and retry.
      // Bytes scale ~ with pixel count, so jump by sqrt(target/size), within 50–90% per step.
      const f = Math.min(0.9, Math.max(0.5, Math.sqrt(target / smallest!.size) * 0.95));
      w = Math.max(1, Math.round(w * f));
      h = Math.max(1, Math.round(h * f));
    }
    return { blob: smallest!, missedTarget: true, transformed: true };
  } finally {
    bitmap.close();
  }
}
