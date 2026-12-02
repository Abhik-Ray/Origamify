import { Button } from "@/components/ui/button";
import { ArrowDown, Gauge, Layers, ShieldCheck, WifiOff } from "lucide-react";

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "Private by design",
    text: "Everything runs in your browser. Your files are never uploaded anywhere.",
  },
  {
    icon: Gauge,
    title: "Fast, multi-threaded",
    text: "ffmpeg compiled to WebAssembly, using several CPU cores at once.",
  },
  {
    icon: Layers,
    title: "Images, video & audio",
    text: "WebP, AVIF, JPEG, PNG, MP4, WebM, MP3 and more. Set a size and it aims for it.",
  },
  {
    icon: WifiOff,
    title: "Works offline",
    text: "Install it as an app. After the first visit it needs no connection.",
  },
];

/** Decorative paper sheets folded behind the logo. */
function PaperStack() {
  return (
    <div aria-hidden className="relative mx-auto size-56 sm:size-72">
      <div className="absolute inset-6 rotate-12 rounded-3xl bg-accent shadow-sm" />
      <div className="absolute inset-6 -rotate-6 rounded-3xl border bg-card shadow-md" />
      <div className="absolute inset-10 flex rotate-3 items-center justify-center rounded-3xl bg-primary shadow-xl">
        <img src={`${import.meta.env.BASE_URL}Origami.svg`} alt="" className="size-2/3 drop-shadow" />
      </div>
    </div>
  );
}

export function Hero({ onStart }: { onStart: () => void }) {
  return (
    <section className="mx-auto w-full max-w-6xl px-4">
      <div className="grid min-h-[calc(100svh-4rem)] items-center gap-10 py-12 lg:grid-cols-[1.2fr_1fr]">
        <div className="text-center lg:text-left">
          <span className="inline-flex items-center gap-2 rounded-full border bg-card/70 px-3 py-1 text-xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-primary" /> Free · No sign-up · No uploads
          </span>
          <h1 className="mt-6 text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
            Fold your files
            <br />
            <span className="text-primary">down to size.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-muted-foreground lg:mx-0">
            Shrink photos, videos and audio right in your browser. Pick a format, set a size,
            and download. Your files never leave your device.
          </p>
          <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center lg:justify-start">
            <Button size="lg" className="h-12 px-7 text-base" onClick={onStart}>
              Start folding <ArrowDown />
            </Button>
            <Button size="lg" variant="ghost" className="h-12 px-5 text-base" asChild>
              <a href="#features">How it works</a>
            </Button>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            Tip: you can drop files anywhere on this page.
          </p>
        </div>
        <PaperStack />
      </div>

      <div id="features" className="scroll-mt-20 grid gap-4 pb-16 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <div key={title} className="rounded-2xl border bg-card p-5">
            <div className="flex size-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <Icon className="size-5" />
            </div>
            <h2 className="mt-4 font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
