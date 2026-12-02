import { useCallback, useEffect, useRef, useState } from "react";
import {
  CancelledError, cancelFFmpeg, compressImage, compressMedia, type Output,
} from "@/lib/engine";
import { extOf, kindOf, renameExt, type Plan, type Settings, type VideoInfo } from "@/lib/formats";
import { learnSize, learnSpeed } from "@/lib/speed";

/** A video's encode plan plus the metadata it was computed from. */
export interface MediaPlan {
  plan: Plan;
  info: VideoInfo;
}

export type Status = "pending" | "working" | "done" | "error" | "skipped" | "cancelled";

export interface Result {
  file: File;
  status: Status;
  progress: number; // 0..1
  output?: Blob;
  outputName?: string;
  url?: string;
  error?: string;
  missedTarget?: boolean;
  /** Seconds left, from the real progress rate (video/audio only). */
  eta?: number;
  /** performance.now() when `eta` was measured, and when this file started. */
  etaAt?: number;
  startedAt?: number;
}

export function useCompress() {
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  /** Wall time of the last whole job, in seconds (null until one finishes). */
  const [elapsed, setElapsed] = useState<number | null>(null);
  /** performance.now() when the current/last job started. */
  const [startedAt, setStartedAt] = useState(0);
  const cancelled = useRef(false);

  // Revoke download URLs that are no longer in results (removed, reset, unmount).
  const live = useRef<Result[]>([]);
  useEffect(() => {
    const keep = new Set(results.map((r) => r.url));
    live.current.forEach((r) => r.url && !keep.has(r.url) && URL.revokeObjectURL(r.url));
    live.current = results;
  }, [results]);
  useEffect(() => () => live.current.forEach((r) => r.url && URL.revokeObjectURL(r.url)), []);

  const compress = useCallback(async (
    files: File[],
    formats: string[],
    settings: Settings[],
    plans: (MediaPlan | undefined)[],
  ) => {
    cancelled.current = false;
    setBusy(true);
    setElapsed(null);
    const jobStart = performance.now();
    setStartedAt(jobStart);
    setResults(files.map((file) => ({ file, status: "pending", progress: 0 })));
    const patch = (i: number, p: Partial<Result> | ((r: Result) => Partial<Result>)) =>
      setResults((rs) =>
        rs.map((r, j) => (j === i ? { ...r, ...(typeof p === "function" ? p(r) : p) } : r)),
      );

    for (let i = 0; i < files.length; i++) {
      if (cancelled.current) {
        patch(i, { status: "cancelled" });
        continue;
      }
      const file = files[i];
      const kind = kindOf(file);
      const ext = formats[i];
      const s = settings[i]; // global merged with this file's overrides
      if (!kind || !ext) {
        patch(i, { status: "skipped", error: "Unsupported type" });
        continue;
      }
      patch(i, { status: "working", progress: 0, startedAt: performance.now() });

      // Pseudo progress only until real progress arrives; after that the bar is
      // the real number, so a slow job never sits at a fake 90%.
      // Media caps at 30% (engine load + probe are short); images have no real progress, so 90%.
      let gotReal = false;
      let t0 = 0, p0 = 0; // where the current (possibly retried) encode started
      const cap = kind === "image" ? 0.9 : 0.3;
      const timer = setInterval(() => {
        if (!gotReal) patch(i, (r) => ({ progress: r.progress + (cap - r.progress) * 0.08 }));
      }, 200);
      try {
        const out: Output =
          kind === "image"
            ? await compressImage(file, ext, s, () => cancelled.current)
            : await compressMedia(
                file,
                kind,
                ext,
                s,
                plans[i]?.plan,
                (p) => {
                  const now = performance.now();
                  if (!gotReal || p < p0) [t0, p0] = [now, p]; // first report, or engine retry reset to 0
                  gotReal = true;
                  // ETA from the observed rate; wait for ~3% so early noise doesn't mislead
                  const rate = (p - p0) / (now - t0);
                  const eta = p - p0 > 0.03 && rate > 0 ? (1 - p) / rate / 1000 : undefined;
                  patch(i, { progress: p, eta, etaAt: now });
                },
                () => cancelled.current,
              );
        // Same format, nothing asked to change, and no gain: hand back the original.
        // A format change, resize, resolution or audio removal is kept even if bigger.
        const keepOriginal =
          ext === extOf(file.name) && !out.transformed && out.blob.size >= file.size;
        const output = keepOriginal ? file : out.blob;
        const mp = plans[i];
        if (mp && out.encodeSeconds) learnSpeed(mp.info, mp.plan, out.encodeSeconds);
        if (mp && kind === "video" && !s.targetMB) learnSize(mp.info, s, out.blob.size);
        patch(i, {
          status: "done",
          eta: undefined,
          progress: 1,
          output,
          url: URL.createObjectURL(output),
          outputName: keepOriginal ? file.name : renameExt(file.name, ext),
          missedTarget: out.missedTarget && !(s.targetMB && output.size <= s.targetMB * 1024 * 1024),
        });
      } catch (e) {
        if (cancelled.current || e instanceof CancelledError) patch(i, { status: "cancelled" });
        else patch(i, { status: "error", error: e instanceof Error ? e.message : String(e) });
      } finally {
        clearInterval(timer);
      }
    }
    setElapsed((performance.now() - jobStart) / 1000);
    setBusy(false);
  }, []);

  const cancel = useCallback(() => {
    cancelled.current = true;
    cancelFFmpeg(); // images stop at their next check
  }, []);

  const remove = useCallback((i: number) => setResults((rs) => rs.filter((_, j) => j !== i)), []);
  const reset = useCallback(() => {
    setResults([]);
    setElapsed(null);
  }, []);

  return { results, busy, elapsed, startedAt, compress, cancel, remove, reset };
}
