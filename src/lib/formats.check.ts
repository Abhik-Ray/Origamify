// Self-check: node --experimental-strip-types src/lib/formats.check.ts
import assert from "node:assert/strict";
import {
  audioBitrateFor, audioKbpsFor, audioKbpsOf, bitrateFor, crfFor, defaultFormat, videoCrfOf, extOf, fitWithin,
  kindOf, renameExt, uniqueNames, parseVideoInfo, estimateSeconds, estimateBytes, guessVideo,
  formatSeconds, DEFAULT_SETTINGS,
} from "./formats.ts";

assert.equal(extOf("a.JPG"), "jpeg");
assert.equal(extOf("noext"), "");
assert.equal(kindOf({ name: "clip.mkv", type: "" }), "video");
assert.equal(kindOf({ name: "song.flac", type: "" }), "audio");
assert.equal(kindOf({ name: "doc.pdf", type: "application/pdf" }), null);
assert.equal(kindOf({ name: "logo.svg", type: "image/svg+xml" }), null);
assert.equal(defaultFormat({ name: "p.jpg", type: "image/jpeg" }), "jpeg");
assert.equal(defaultFormat({ name: "p.gif", type: "image/gif" }), "webp");
assert.equal(defaultFormat({ name: "v.mov", type: "video/quicktime" }), "mp4");
assert.equal(renameExt("p.png", "jpeg"), "p.jpg");
assert.equal(renameExt(".hidden", "mp3"), ".hidden.mp3");


assert.equal(crfFor(100), 18);
assert.equal(crfFor(10), 40);
assert.equal(crfFor(500), 18); // clamped
assert.equal(audioKbpsFor(10), 64);
assert.equal(audioKbpsFor(100), 256);
// per-file detail overrides the derived value
assert.equal(videoCrfOf({ ...DEFAULT_SETTINGS, quality: 100 }), 18);
assert.equal(videoCrfOf({ ...DEFAULT_SETTINGS, quality: 100, videoCrf: 30 }), 30);
assert.equal(audioKbpsOf({ ...DEFAULT_SETTINGS, audioKbps: 320 }), 320);

// 10 MB over 100 s = ~760 kbps total, minus 128 audio
assert.equal(bitrateFor(10_000_000, 100, 128), 632);
assert.equal(bitrateFor(1000, 100, 128), 100); // floor
assert.equal(audioBitrateFor(1_000_000, 60), 126);
assert.equal(audioBitrateFor(100_000_000, 10), 320);

assert.deepEqual(fitWithin(4000, 3000, 1280), { w: 1280, h: 960 });
assert.deepEqual(fitWithin(800, 600, 1280), { w: 800, h: 600 });
assert.deepEqual(fitWithin(800, 600, null), { w: 800, h: 600 });

assert.deepEqual(uniqueNames(["a.jpg", "A.jpg", "a.jpg", "b"]), ["a.jpg", "A (1).jpg", "a (2).jpg", "b"]);

// --- time estimates ---
const probeLog = `  Duration: 00:01:01.26, start: 0.000000, bitrate: 55162 kb/s
  Stream #0:0[0x1]: Video: h264 (Main) (avc1 / 0x31637661), yuv420p(bt709, progressive), 1080x1920, 52852 kb/s, SAR 1:1 DAR 9:16, 59.94 fps, 59.94 tbr`;
const info = parseVideoInfo(probeLog)!;
assert.deepEqual(info, { width: 1080, height: 1920, fps: 59.94, duration: 61.26 });
assert.equal(parseVideoInfo("garbage"), null);

// The user's real run: ~350 s at veryfast, full size → ~21.7 Mpx/s
const full = { preset: "veryfast" as const, fps: null, height: null };
const thr = (61.26 * 59.94 * 1080 * 1920) / 350 / 1e6;
assert.ok(Math.abs(estimateSeconds(info, full, thr) - 350) < 1);
// 720p short side = (720/1080)^2 of the pixels; 30 fps halves frames; decode share stays
const small = estimateSeconds(info, { preset: "ultrafast", fps: 30, height: 720 }, thr);
assert.ok(small < 350 * 0.45 && small > 350 * 0.3, String(small));

const S = { ...DEFAULT_SETTINGS };
const g = guessVideo(info, S, thr);
assert.deepEqual(g.plan, full);
assert.ok(Math.abs(g.seconds - 350) < 1);
// size guess: lower resolution or worse CRF → smaller; max size caps it
assert.ok(guessVideo(info, { ...S, videoHeight: 720 }, thr).bytes < g.bytes);
assert.ok(guessVideo(info, { ...S, videoCrf: 30 }, thr).bytes < g.bytes);
assert.equal(guessVideo(info, { ...S, targetMB: 1 }, thr).bytes, 1024 * 1024);
// learned size correction scales the guess (but never past a max size)
assert.ok(Math.abs(guessVideo(info, S, thr, 0.5).bytes - g.bytes / 2) < 1);
assert.equal(guessVideo(info, { ...S, targetMB: 1 }, thr, 1000).bytes, 1024 * 1024);
assert.ok(estimateBytes(info, full, 23, 0) > 0);

assert.equal(formatSeconds(45), "45 s");
assert.equal(formatSeconds(400), "6 min 40 s");
assert.equal(formatSeconds(1500), "25 min");
assert.equal(formatSeconds(4000), "1 h 6 min");

console.log("formats.check: ok");
