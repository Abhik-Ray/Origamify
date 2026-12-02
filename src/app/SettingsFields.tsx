import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { audioKbpsOf, imageQualityOf, videoCrfOf, type Kind, type Settings } from "@/lib/formats";
import { cn } from "@/lib/utils";
import { useEffect, useState, type ReactNode } from "react";

const IMAGE_DIMS = [3840, 2560, 1920, 1280, 800];
const VIDEO_HEIGHTS = [1080, 720, 480, 360];

/** Which settings matter for which kind of file. */
const RELEVANT: Record<keyof Settings, Kind[]> = {
  quality: ["image", "video", "audio"],
  imageQuality: ["image"],
  videoCrf: ["video"],
  audioKbps: ["audio"],
  targetMB: ["image", "video", "audio"],
  imageMaxDim: ["image"],
  videoHeight: ["video"],
  removeAudio: ["video"],
};

function NumSelect(props: {
  id: string;
  value: number | null;
  options: number[];
  suffix: string;
  disabled: boolean;
  onChange: (v: number | null) => void;
}) {
  return (
    <Select
      value={props.value ? String(props.value) : "orig"}
      disabled={props.disabled}
      onValueChange={(v) => props.onChange(v === "orig" ? null : Number(v))}
    >
      <SelectTrigger id={props.id} size="sm" className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="orig">Original</SelectItem>
        {props.options.map((o) => (
          <SelectItem key={o} value={String(o)}>
            {o}
            {props.suffix}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Units for a stored value: name → how many stored units one of it is. */
type Units = Record<string, number>;
const SIZE_UNITS: Units = { KB: 1 / 1024, MB: 1 }; // stored in MB

const toText = (v: number | null, mult: number) =>
  v == null ? "" : String(Number((v / mult).toFixed(2)));

/**
 * Number + unit select (500 KB, 2 min). The setting is stored in one base unit;
 * switching units keeps the typed number and reinterprets it (500 MB → 500 KB).
 */
function UnitInput({
  id,
  value,
  units,
  bigUnitFrom,
  disabled,
  highlight,
  placeholder,
  onChange,
}: {
  id: string;
  value: number | null;
  units: Units;
  bigUnitFrom: number; // values ≥ this start in the bigger unit
  disabled: boolean;
  highlight: boolean;
  placeholder: string;
  onChange: (v: number | null) => void;
}) {
  const [small, big] = Object.keys(units);
  const [unit, setUnit] = useState(value != null && value < bigUnitFrom ? small : big);
  // Local text so partial input like "0." isn't wiped while typing.
  const [text, setText] = useState(() => toText(value, units[unit]));

  // Resync when the value changes from outside (e.g. "Use global").
  useEffect(() => {
    const typed = parseFloat(text);
    const typedValue = typed > 0 ? typed * units[unit] : null;
    if (Math.abs((typedValue ?? 0) - (value ?? 0)) > 1e-9) setText(toText(value, units[unit]));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to outside changes
  }, [value]);

  const push = (t: string, u: string) => {
    const v = parseFloat(t);
    onChange(v > 0 ? v * units[u] : null);
  };

  return (
    <div className="flex items-center gap-2">
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        placeholder={placeholder}
        className={cn("h-8", highlight && "border-primary/50")}
        disabled={disabled}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          push(e.target.value, unit);
        }}
      />
      <Select
        value={unit}
        disabled={disabled}
        onValueChange={(u) => {
          setUnit(u);
          push(text, u);
        }}
      >
        <SelectTrigger size="sm" className="w-20 shrink-0" aria-label="Max file size unit">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.keys(units).map((u) => (
            <SelectItem key={u} value={u}>
              {u}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * The settings form, shared by the global panel and per-file overrides.
 * `kinds` limits which fields show; `overridden` marks fields that differ from global.
 */
export function SettingsFields({
  id,
  value: s,
  onChange,
  disabled,
  kinds,
  overridden,
  grouped,
  className,
}: {
  id: string;
  value: Settings;
  onChange: (s: Settings) => void;
  disabled: boolean;
  kinds: Kind[];
  overridden?: Set<keyof Settings>;
  grouped?: boolean; // global panel: show section headings
  className?: string;
}) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...s, [k]: v });
  const show = (k: keyof Settings) => RELEVANT[k].some((kind) => kinds.includes(kind));

  const row = (k: keyof Settings, label: string, control: ReactNode, hint?: string) =>
    show(k) && (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={`${id}-${k}`} className="text-sm">
            {label}
          </Label>
          {overridden?.has(k) && (
            <span className="text-[0.65rem] font-medium uppercase tracking-wide text-primary">
              Custom
            </span>
          )}
        </div>
        {control}
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    );

  // Quality sliders: one simple knob globally, the real encoder param per file.
  const slider = (
    k: "quality" | "imageQuality" | "videoCrf" | "audioKbps",
    label: string,
    value: number,
    [min, max, step]: [number, number, number],
    shown: string,
    hint?: string,
  ) =>
    row(
      k,
      label,
      <div className="flex items-center gap-3">
        <Slider
          id={`${id}-${k}`}
          min={min}
          max={max}
          step={step}
          value={[value]}
          disabled={disabled}
          onValueChange={([v]) => set(k, v)}
        />
        <span className="w-16 shrink-0 text-right text-sm tabular-nums">{shown}</span>
      </div>,
      hint,
    );
  // Global panel: one simple quality knob. Per file: the real encoder param for its kind.
  const detail = !grouped;

  const heading = (text: string, visible: boolean) =>
    grouped &&
    visible && (
      <h3 className="pt-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground first:pt-0">
        {text}
      </h3>
    );

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {heading("General", true)}
      {grouped && slider("quality", "Quality", s.quality, [10, 100, 5], `${s.quality}%`)}
      {row(
        "targetMB",
        "Max file size",
        <UnitInput
          id={`${id}-targetMB`}
          value={s.targetMB}
          units={SIZE_UNITS}
          bigUnitFrom={1}
          placeholder="No limit"
          disabled={disabled}
          highlight={!!overridden?.has("targetMB")}
          onChange={(v) => set("targetMB", v)}
        />,
        grouped ? "Per file, best effort." : undefined,
      )}

      {heading("Images", show("imageMaxDim"))}
      {detail && slider("imageQuality", "Image quality", imageQualityOf(s), [10, 100, 5], `${imageQualityOf(s)}%`)}
      {row(
        "imageMaxDim",
        "Max dimensions",
        <NumSelect
          id={`${id}-imageMaxDim`}
          value={s.imageMaxDim}
          options={IMAGE_DIMS}
          suffix=" px"
          disabled={disabled}
          onChange={(v) => set("imageMaxDim", v)}
        />,
      )}

      {heading("Video", show("videoHeight"))}
      {detail &&
        slider("videoCrf", "Quality (CRF)", videoCrfOf(s), [18, 40, 1], `CRF ${videoCrfOf(s)}`,
          "Lower = better, bigger file. Ignored with a max size.")}
      {row(
        "videoHeight",
        "Resolution",
        <NumSelect
          id={`${id}-videoHeight`}
          value={s.videoHeight}
          options={VIDEO_HEIGHTS}
          suffix="p"
          disabled={disabled}
          onChange={(v) => set("videoHeight", v)}
        />,
        grouped ? "Shorter side, e.g. 720p = 1280×720 or 720×1280. Never upscales." : undefined,
      )}
      {show("removeAudio") && (
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={`${id}-removeAudio`} className="text-sm">
            Remove audio
            {overridden?.has("removeAudio") && (
              <span className="ml-2 text-[0.65rem] font-medium uppercase tracking-wide text-primary">
                Custom
              </span>
            )}
          </Label>
          <Switch
            id={`${id}-removeAudio`}
            checked={s.removeAudio}
            disabled={disabled}
            onCheckedChange={(v) => set("removeAudio", v)}
          />
        </div>
      )}
      {detail &&
        slider("audioKbps", "Audio bitrate", audioKbpsOf(s), [64, 320, 16], `${audioKbpsOf(s)} kbps`,
          "Ignored with a max size.")}
    </div>
  );
}
