import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import type { Result } from "@/hooks/useCompress";
import {
  FORMATS, formatSeconds, kindOf, type Guess, type Settings,
} from "@/lib/formats";
import { cn, formatBytes } from "@/lib/utils";
import {
  CircleAlert, CircleCheck, Download, FileImage, FileVideo, Music, RotateCcw, SlidersHorizontal, X,
} from "lucide-react";
import { useRef, useState } from "react";
import { SettingsFields } from "./SettingsFields";

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
    >
      <div
        className="h-full rounded-full bg-primary transition-[width] duration-200"
        style={{ width: `${Math.round(value * 100)}%` }}
      />
    </div>
  );
}

const KIND_ICON = { image: FileImage, video: FileVideo, audio: Music };

function Status({ r }: { r: Result }) {
  switch (r.status) {
    case "pending":
      return <span className="text-muted-foreground">Waiting…</span>;
    case "cancelled":
      return <span className="text-muted-foreground">Cancelled</span>;
    case "skipped":
    case "error":
      return (
        <span className="flex items-center gap-1 text-destructive">
          <CircleAlert className="size-3.5" /> {r.error}
        </span>
      );
    case "working":
      return (
        <div className="flex w-full items-center gap-3">
          <ProgressBar value={r.progress} />
          <span className="shrink-0 text-right tabular-nums text-muted-foreground">
            {Math.round(r.progress * 100)}%
            {r.eta != null && ` · about ${formatSeconds(r.eta)} left`}
          </span>
        </div>
      );
  }
  const saved = 1 - r.output!.size / r.file.size;
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      <CircleCheck className="size-3.5 text-primary" />
      <span>
        {formatBytes(r.file.size)} → <strong className="font-semibold">{formatBytes(r.output!.size)}</strong>
      </span>
      <span
        className={cn(
          "rounded-full px-1.5 text-xs font-medium",
          saved > 0 ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground",
        )}
      >
        {saved > 0
          ? `-${Math.round(saved * 100)}%`
          : r.output === r.file
            ? "already small"
            : `+${Math.round(-saved * 100)}%`}
      </span>
      {r.missedTarget && (
        <span className="text-xs text-muted-foreground">
          above max size
        </span>
      )}
    </span>
  );
}

/** Before running: size now, then guessed time and output size. */
function Estimate({
  size,
  estimate,
  probing,
}: {
  size: number;
  estimate?: Guess;
  probing?: boolean;
}) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground">
      <span>{formatBytes(size)}</span>
      {probing && <span>· estimating…</span>}
      {estimate && (
        <span title="Guess: sharpens after each video you compress, as it learns how your videos compress">
          · ≈ {formatSeconds(estimate.seconds)} · ≈ {formatBytes(estimate.bytes)} out
        </span>
      )}
          </span>
  );
}

export function FileRow({
  index,
  file,
  result,
  format,
  busy,
  global,
  override,
  onFormat,
  onOverride,
  onRemove,
  estimate,
  probing,
}: {
  index: number;
  file: File;
  result?: Result;
  format: string;
  busy: boolean;
  global: Settings;
  override: Partial<Settings>;
  onFormat: (f: string) => void;
  onOverride: (o: Partial<Settings>) => void;
  onRemove: () => void;
  estimate?: Guess;
  probing?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const seeded = useRef(false);
  // Opening a file's settings fills its max size with 80% of the file, once. It becomes this
  // file's own setting (edit or clear it freely). Skipped after a run, since changing a setting
  // clears results, and when a global max size is already set.
  const toggle = () => {
    if (!open && !seeded.current && !result && !busy && override.targetMB == null && global.targetMB == null) {
      seeded.current = true;
      onOverride({ ...override, targetMB: (file.size * 0.8) / (1024 * 1024) });
    }
    setOpen(!open);
  };
  const kind = kindOf(file)!;
  const Icon = KIND_ICON[kind];
  const custom = Object.keys(override).length > 0;

  return (
    <li className="rounded-xl border bg-card p-3 transition-colors hover:border-primary/30">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <Icon className="size-5" />
        </div>
        {/* basis forces controls onto their own line on narrow screens */}
        <div className="min-w-0 flex-1 basis-[calc(100%-3.25rem)] sm:basis-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium" title={file.name}>
              {file.name}
            </span>
            {custom && (
              <span className="shrink-0 rounded-full bg-primary/15 px-1.5 text-[0.65rem] font-semibold uppercase tracking-wide text-primary">
                Custom
              </span>
            )}
          </div>
          <div className="mt-0.5 text-xs">
            {result ? (
              <Status r={result} />
            ) : (
              <Estimate size={file.size} estimate={estimate} probing={probing} />
            )}
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Select value={format} disabled={busy} onValueChange={onFormat}>
            <SelectTrigger size="sm" className="w-[5.5rem]" aria-label={`Output format for ${file.name}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FORMATS[kind].map((f) => (
                <SelectItem key={f} value={f}>
                  {f.toUpperCase()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="icon-sm"
            variant={open ? "secondary" : "ghost"}
            aria-label={`Customize settings for ${file.name}`}
            aria-expanded={open}
            onClick={toggle}
          >
            <SlidersHorizontal />
          </Button>
          {result?.status === "done" && (
            <Button size="icon-sm" variant="ghost" asChild>
              <a href={result.url} download={result.outputName} aria-label={`Download ${result.outputName}`}>
                <Download />
              </a>
            </Button>
          )}
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={busy}
            onClick={onRemove}
            aria-label={`Remove ${file.name}`}
          >
            <X />
          </Button>
        </div>
      </div>

      {open && (
        <div className="mt-3 rounded-lg border border-dashed bg-muted/50 p-3">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Settings for this file
            </span>
            <Button
              size="xs"
              variant="ghost"
              disabled={!custom || busy}
              onClick={() => onOverride({})}
            >
              <RotateCcw /> Use global
            </Button>
          </div>
          <SettingsFields
            id={`file-${index}`}
            value={{ ...global, ...override }}
            kinds={[kind]}
            disabled={busy}
            className="sm:grid sm:grid-cols-2 sm:gap-x-6"
            overridden={new Set(Object.keys(override) as (keyof Settings)[])}
            onChange={(next) => {
              // Keep only fields that differ from global, so later global edits still apply.
              const o: Partial<Settings> = {};
              for (const k of Object.keys(next) as (keyof Settings)[]) {
                if (next[k] !== global[k]) (o as Record<string, unknown>)[k] = next[k];
              }
              onOverride(o);
            }}
          />
        </div>
      )}
    </li>
  );
}
