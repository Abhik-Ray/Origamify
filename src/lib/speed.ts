// Device encode speed (Mpx/s at veryfast, full size), shared across components and
// remembered between visits. Starts from a quick benchmark, then learns from real runs.
import { estimateSeconds, rawVideoBytes, type Plan, type Settings, type VideoInfo } from "@/lib/formats";

const KEY = "origamify-speed";
const load = (key: string) => {
  try {
    const v = Number(localStorage.getItem(key));
    return v > 0 ? v : null;
  } catch {
    return null;
  }
};
let speed = load(KEY);
// Real output size / CRF-curve guess, learned from finished videos (content varies ~5x).
const SIZE_KEY = "origamify-size-factor";
let sizeFactor = load(SIZE_KEY) ?? 1;
const listeners = new Set<() => void>();

export const getSpeed = () => speed;
export const getSizeFactor = () => sizeFactor;

export function subscribeSpeed(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setSpeed(v: number) {
  speed = v;
  try {
    localStorage.setItem(KEY, String(v));
  } catch {
    /* storage blocked: re-benchmark next visit */
  }
  listeners.forEach((fn) => fn());
}

/** Fold a real run into the estimate (average with what we had). */
export function learnSpeed(info: VideoInfo, plan: Plan, seconds: number) {
  if (seconds < 3) return; // too short to say anything
  // estimateSeconds is linear in 1/speed: solve for the speed that predicts `seconds`.
  const measured = estimateSeconds(info, plan, 1) / seconds;
  setSpeed(speed ? (speed + measured) / 2 : measured);
}

/** Fold a finished video's real size into the size correction (CRF runs only: a max size sets its own). */
export function learnSize(info: VideoInfo, s: Settings, actualBytes: number) {
  const raw = rawVideoBytes(info, s);
  if (!(raw > 0) || !(actualBytes > 0)) return;
  const ratio = Math.min(20, Math.max(0.05, actualBytes / raw)); // one odd clip can't wreck it
  // Geometric blend: ratios multiply, so average them in log space.
  sizeFactor = Math.sqrt(sizeFactor * ratio);
  try {
    localStorage.setItem(SIZE_KEY, String(sizeFactor));
  } catch {
    /* storage blocked: relearn next visit */
  }
  listeners.forEach((fn) => fn());
}
