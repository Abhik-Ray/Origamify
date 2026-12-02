import { Button } from "@/components/ui/button";
import {
  Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle,
} from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useCompress, type MediaPlan } from "@/hooks/useCompress";
import { useVideoInfo } from "@/hooks/useVideoInfo";
import { benchmarkSpeed } from "@/lib/engine";
import { setSpeed } from "@/lib/speed";
import {
  ACCEPT, DEFAULT_SETTINGS, defaultFormat, estimateSeconds, fileKey, FORMATS, formatSeconds, guessVideo, kindOf,
  SUPPORTED, uniqueNames, type Guess,
  type Kind, type Settings,
} from "@/lib/formats";
import { cn, formatBytes } from "@/lib/utils";
import { zipSync } from "fflate";
import { FolderDown, Gauge, Lock, Trash2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FileRow, ProgressBar } from "./FileRow";
import { Hero } from "./Hero";
import { SettingsFields } from "./SettingsFields";
import { ThemeToggle } from "./ThemeToggle";

const ALL_KINDS: Kind[] = ["image", "video", "audio"];
// Reference clips for the speed test result: one minute at 30 fps, encoded at full size.
const SAMPLES = [
  { label: "720p", width: 1280, height: 720 },
  { label: "1080p", width: 1920, height: 1080 },
  { label: "4K", width: 3840, height: 2160 },
];
const KIND_LABEL: Record<Kind, string> = { image: "Images", video: "Videos", audio: "Audio" };

// Settings used to be saved between visits; drop any leftover copy (settings no longer persist).
try {
  localStorage.removeItem("origamify-settings");
} catch {
  /* storage blocked: nothing to clean */
}

async function downloadZip(entries: { name: string; blob: Blob }[]) {
  const names = uniqueNames(entries.map((e) => e.name));
  const files: Record<string, [Uint8Array, { level: 0 }]> = {};
  for (let i = 0; i < entries.length; i++) {
    // level 0 = store: outputs are already compressed
    files[names[i]] = [new Uint8Array(await entries[i].blob.arrayBuffer()), { level: 0 }];
  }
  const url = URL.createObjectURL(new Blob([zipSync(files).slice()], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "origamify.zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const MainApp = () => {
  const [files, setFiles] = useState<File[]>([]);
  const [formats, setFormats] = useState<string[]>([]);
  const [overrides, setOverrides] = useState<Partial<Settings>[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const { results, busy, elapsed, startedAt, compress, cancel, remove, reset } = useCompress();
  const { infos, speed, sizeFactor } = useVideoInfo(files);
  // Tick once a second while a job runs, for the live elapsed time.
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!busy) return;
    setNow(performance.now());
    const t = setInterval(() => setNow(performance.now()), 1000);
    return () => clearInterval(t);
  }, [busy]);
  const [benchmarking, setBenchmarking] = useState(false);
  const [benchError, setBenchError] = useState(false);
  const runBenchmark = async () => {
    setBenchmarking(true);
    setBenchError(false);
    try {
      setSpeed(await benchmarkSpeed());
    } catch (e) {
      console.warn("Speed benchmark failed", e);
      setBenchError(true);
    } finally {
      setBenchmarking(false);
    }
  };
  const appRef = useRef<HTMLElement>(null);
  const scrollToApp = () => appRef.current?.scrollIntoView({ block: "start" });

  const addFiles = (list: FileList | File[]) => {
    const incoming = Array.from(list);
    setRejected(incoming.filter((f) => !kindOf(f)).map((f) => f.name));
    const seen = new Set(files.map(fileKey));
    const fresh = incoming.filter((f) => kindOf(f) && !seen.has(fileKey(f)) && seen.add(fileKey(f)));
    if (!fresh.length) return;
    // dropped onto the hero: bring the tool into view
    if ((appRef.current?.getBoundingClientRect().top ?? 0) > window.innerHeight / 2) scrollToApp();
    reset();
    setFiles([...files, ...fresh]);
    setFormats([...formats, ...fresh.map(defaultFormat)]);
    setOverrides([...overrides, ...fresh.map(() => ({}))]);
  };

  const removeAt = (i: number) => {
    if (results.length) remove(i);
    const keep = (_: unknown, j: number) => j !== i;
    setFiles(files.filter(keep));
    setFormats(formats.filter(keep));
    setOverrides(overrides.filter(keep));
  };

  const clearAll = () => {
    reset();
    setFiles([]);
    setFormats([]);
    setOverrides([]);
    setRejected([]);
  };

  // Changing what a file will produce invalidates its old result.
  const setFormatWhere = (pred: (i: number) => boolean, f: string) => {
    reset();
    setFormats(formats.map((x, i) => (pred(i) ? f : x)));
  };
  const setOverrideAt = (i: number, o: Partial<Settings>) => {
    reset();
    setOverrides(overrides.map((x, j) => (j === i ? o : x)));
  };

  const kindsPresent = ALL_KINDS.filter((k) => files.some((f) => kindOf(f) === k));
  const done = results.filter((r) => r.status === "done" && r.output);
  const before = done.reduce((n, r) => n + r.file.size, 0);
  const after = done.reduce((n, r) => n + r.output!.size, 0);
  const finished = results.filter((r) => r.status !== "pending" && r.status !== "working").length;
  const overall = results.length
    ? (finished + (results.find((r) => r.status === "working")?.progress ?? 0)) / results.length
    : 0;
  const totalSize = files.reduce((n, f) => n + f.size, 0);

  // Per-file effective settings and, for videos we've probed, the time/size guess.
  const effective = overrides.map((o) => ({ ...settings, ...o }));
  const estimates: (Guess | undefined)[] = files.map((f, i) => {
    const info = infos[fileKey(f)];
    return info && speed ? guessVideo(info, effective[i], speed, sizeFactor) : undefined;
  });
  const plans: (MediaPlan | undefined)[] = estimates.map((e, i) => {
    const info = infos[fileKey(files[i])];
    return e && info ? { plan: e.plan, info } : undefined;
  });
  const videoCount = files.filter((f) => kindOf(f) === "video").length;
  const estimatedTotal = estimates.reduce((n, e) => n + (e?.seconds ?? 0), 0);
  const allEstimated = estimates.filter(Boolean).length === videoCount;
  // Live job time: elapsed so far + what's left. Time-based, so it counts down between progress
  // reports instead of drifting up with the clock: the current file's ETA minus time since it was
  // measured, else its guess minus time spent on it; pending files add their guesses.
  const liveElapsed = Math.max(0, (now - startedAt) / 1000);
  const remaining = results.reduce((n, r, i) => {
    const est = estimates[i]?.seconds ?? 0;
    if (r.status === "pending") return n + est;
    if (r.status === "working")
      return n + Math.max(0, r.eta != null ? r.eta - (now - r.etaAt!) / 1000 : est - (now - r.startedAt!) / 1000);
    return n;
  }, 0);

  return (
    <div
      id="top"
      className="flex min-h-screen flex-col"
      // Drop anywhere on the page; also stops the browser opening a mis-dropped file.
      onDragOver={(e) => {
        e.preventDefault();
        if (!busy) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (!busy) addFiles(e.dataTransfer.files);
      }}
    >
      <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-3 px-4">
          <a href="#top" className="flex items-center gap-3 rounded-xl" aria-label="Origamify, back to top">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary shadow-sm">
              <img src={`${import.meta.env.BASE_URL}Origami.svg`} alt="" className="size-7" />
            </div>
            <div className="leading-tight">
              <div className="text-lg font-semibold tracking-tight">Origamify</div>
              <div className="text-xs text-muted-foreground">Fold down on file sizes</div>
            </div>
          </a>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border px-3 py-1 text-xs text-muted-foreground sm:flex">
              <Lock className="size-3" /> Files never leave your device
            </span>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <Hero onStart={scrollToApp} />

      <section aria-labelledby="speed-title" className="border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
              <Gauge className="size-6" />
            </div>
            <div className="max-w-xl">
              <h2 id="speed-title" className="text-2xl font-semibold tracking-tight">Test your device speed</h2>
              <p className="text-sm text-muted-foreground">
                Encodes 2 seconds of test video to measure this device, so every video shows how long
                it will take before you compress. Takes about 10–30 seconds.
              </p>
              <p
                role="status"
                className={cn("mt-2 text-sm font-medium", benchError ? "text-destructive" : "text-muted-foreground")}
              >
                {benchError
                  ? "Benchmark failed, try again."
                  : benchmarking
                    ? "Measuring…"
                    : speed
                      ? "Done. Here's roughly how long compressing takes on this device:"
                      : "Not run yet: no time estimates."}
              </p>
            </div>
          </div>
          <Button size="lg" className="px-6" disabled={busy || benchmarking} onClick={runBenchmark}>
            <Gauge /> {benchmarking ? "Benchmarking…" : speed ? "Run again" : "Run benchmark"}
          </Button>
        </div>
        {speed && !benchError && (
          <dl className="grid gap-3 sm:grid-cols-3">
            {SAMPLES.map((v) => (
              <div key={v.label} className="rounded-2xl border bg-card p-4">
                <dt className="text-sm text-muted-foreground">1-minute {v.label} video</dt>
                <dd className="text-2xl font-semibold tabular-nums">
                  ≈ {formatSeconds(
                    estimateSeconds({ ...v, fps: 30, duration: 60 }, { preset: "veryfast", fps: null, height: null }, speed),
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
        </div>
      </section>

      <main
        id="app"
        ref={appRef}
        className="mx-auto grid w-full max-w-6xl flex-1 scroll-mt-16 gap-6 border-t px-4 py-10 lg:grid-cols-[320px_1fr]"
      >
        <div className="lg:col-span-2">
          <h2 className="text-2xl font-semibold tracking-tight">Compress your files</h2>
          <p className="text-sm text-muted-foreground">
            Add files, tune the settings, then hit Origamify.
          </p>
        </div>
        {/* Global settings */}
        <aside className="order-2 lg:order-1">
          <Card className="lg:sticky lg:top-24">
            <CardHeader>
              <CardTitle>Global settings</CardTitle>
              <CardDescription>Applies to every file unless you customize it.</CardDescription>
            </CardHeader>
            <CardContent>
              <SettingsFields
                id="global"
                value={settings}
                onChange={setSettings}
                kinds={ALL_KINDS}
                disabled={busy}
                grouped
              />
            </CardContent>
          </Card>
        </aside>

        <section className="order-1 flex min-w-0 flex-col gap-6 lg:order-2">
          {/* Drop zone */}
          <div>
            <input
              id="file-input"
              type="file"
              multiple
              accept={ACCEPT}
              disabled={busy}
              className="peer sr-only"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = ""; // allow re-picking the same file
              }}
            />
            <label
              htmlFor="file-input"
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed bg-card/60 px-6 text-center transition-all",
                "hover:border-primary/60 hover:bg-accent/40 peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50",
                files.length ? "min-h-52 py-8" : "min-h-80 py-12",
                dragging && "scale-[1.01] border-primary bg-accent/60",
                busy && "pointer-events-none opacity-60",
              )}
            >
              <div
                className={cn(
                  "flex size-16 items-center justify-center rounded-2xl bg-accent text-accent-foreground transition-transform",
                  dragging && "-translate-y-1",
                )}
              >
                <Upload className="size-7" />
              </div>
              <div>
                <div className="text-lg font-semibold">
                  {dragging ? "Drop to add" : "Drop files here"}
                </div>
                <div className="text-sm text-muted-foreground">
                  or <span className="font-medium text-primary underline-offset-4 hover:underline">browse</span>{" "}
                  your device
                </div>
              </div>
              <div className="flex max-w-lg flex-wrap justify-center gap-1.5">
                {ALL_KINDS.map((k) => (
                  <span key={k} className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">
                    {KIND_LABEL[k]}: {SUPPORTED[k].filter((e) => e !== "jpeg").join(", ")}
                  </span>
                ))}
              </div>
            </label>

            {rejected.length > 0 && (
              <div
                role="alert"
                className="mt-3 flex items-start justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <span>
                  Skipped {rejected.length} unsupported file{rejected.length > 1 && "s"}: {rejected.join(", ")}
                </span>
                <button type="button" aria-label="Dismiss" onClick={() => setRejected([])}>
                  <X className="size-4" />
                </button>
              </div>
            )}
          </div>

          {/* Files */}
          {files.length > 0 && (
            // overflow-visible + pb-0: lets the footer stick to the viewport bottom
            <Card className="overflow-visible pb-0">
              <CardHeader>
                <CardTitle>
                  Files{" "}
                  <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                    {files.length}
                  </span>
                </CardTitle>
                <CardDescription>{formatBytes(totalSize)} total</CardDescription>
                <CardAction>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={clearAll}>
                    <Trash2 /> Clear
                  </Button>
                </CardAction>
              </CardHeader>

              <CardContent className="flex flex-col gap-4">
                {/* Format for all files of a kind */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-muted/60 px-3 py-2 text-sm">
                  <span className="font-medium">Convert all</span>
                  {kindsPresent.map((k) => (
                    <div key={k} className="flex items-center gap-2">
                      <span className="text-muted-foreground">{KIND_LABEL[k]}</span>
                      <Select
                        value=""
                        disabled={busy}
                        onValueChange={(f) => setFormatWhere((i) => kindOf(files[i]) === k, f)}
                      >
                        <SelectTrigger size="sm" aria-label={`Set format for all ${KIND_LABEL[k].toLowerCase()}`}>
                          <SelectValue placeholder="Format" />
                        </SelectTrigger>
                        <SelectContent>
                          {FORMATS[k].map((f) => (
                            <SelectItem key={f} value={f}>
                              {f.toUpperCase()}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>

                {busy && (
                  <div className="flex items-center gap-3 text-sm">
                    <span className="shrink-0 font-medium">Folding</span>
                    <ProgressBar value={overall} className="h-2" />
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {finished} / {results.length}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {formatSeconds(liveElapsed)}
                      {remaining > 0 && ` / ≈ ${formatSeconds(liveElapsed + remaining)}`}
                    </span>
                  </div>
                )}

                <ul className="flex flex-col gap-2">
                  {files.map((file, i) => (
                    <FileRow
                      key={fileKey(file)}
                      index={i}
                      file={file}
                      result={results[i]}
                      format={formats[i]}
                      busy={busy}
                      global={settings}
                      override={overrides[i]}
                      onFormat={(f) => setFormatWhere((j) => j === i, f)}
                      onOverride={(o) => setOverrideAt(i, o)}
                      onRemove={() => removeAt(i)}
                      estimate={estimates[i]}
                      probing={!!speed && kindOf(file) === "video" && !(fileKey(file) in infos)}
                    />
                  ))}
                </ul>
              </CardContent>

              {/* sticky so the main action stays reachable with long file lists */}
              <CardFooter className="sticky bottom-0 z-10 flex flex-col items-stretch gap-3 rounded-b-2xl border-t bg-card/95 py-4 backdrop-blur sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm">
                  {done.length > 0 ? (
                    <>
                      <span className="font-semibold">
                        {after < before
                          ? `Saved ${formatBytes(before - after)} (-${Math.round((1 - after / before) * 100)}%)`
                          : after === before
                            ? "No savings"
                            : `Grew by ${formatBytes(after - before)}`}
                      </span>{" "}
                      <span className="text-muted-foreground">
                        across {done.length} file{done.length > 1 && "s"}
                        {elapsed != null && (
                          <>
                            {" "}in <span className="font-semibold text-foreground tabular-nums">{formatSeconds(elapsed)}</span>
                          </>
                        )}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">
                      {videoCount && !speed
                        ? "Run the speed test above to see how long videos will take."
                        : "Ready when you are."}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 *:flex-1 sm:*:flex-none">
                  {!busy && !done.length && !!speed && videoCount > 0 && (
                    <span className="text-right text-sm text-muted-foreground">
                      Estimated time{" "}
                      <span className="font-semibold text-foreground tabular-nums">
                        {estimatedTotal ? `≈ ${formatSeconds(estimatedTotal)}` : "…"}
                      </span>
                      {estimatedTotal > 0 && !allEstimated && " so far"}
                    </span>
                  )}
                  {done.length > 1 && (
                    <Button
                      variant="outline"
                      disabled={busy || zipping}
                      onClick={async () => {
                        setZipping(true);
                        try {
                          await downloadZip(done.map((r) => ({ name: r.outputName!, blob: r.output! })));
                        } finally {
                          setZipping(false);
                        }
                      }}
                    >
                      <FolderDown /> {zipping ? "Zipping…" : "Download all"}
                    </Button>
                  )}
                  {busy ? (
                    <Button variant="destructive" size="lg" onClick={cancel}>
                      Cancel
                    </Button>
                  ) : (
                    <Button
                      size="lg"
                      className="px-6"
                      onClick={() =>
                        compress(files, formats, effective, plans)
                      }
                    >
                      Origamify
                    </Button>
                  )}
                </div>
              </CardFooter>
            </Card>
          )}
        </section>
      </main>

      <footer className="py-6 text-center text-xs text-muted-foreground">
        Runs locally in your browser, free and private. If it slows down, it's on your system, buddy.
      </footer>
    </div>
  );
};
