import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { probeInfo } from "@/lib/engine";
import { fileKey, kindOf, type VideoInfo } from "@/lib/formats";
import { getSizeFactor, getSpeed, subscribeSpeed } from "@/lib/speed";

/**
 * Reads each video's resolution/fps/length as it's added, plus the device speed (set by
 * the user-run benchmark). `infos[key]` is undefined while probing, null if unreadable.
 */
export function useVideoInfo(files: File[]) {
  const [infos, setInfos] = useState<Record<string, VideoInfo | null>>({});
  const speed = useSyncExternalStore(subscribeSpeed, getSpeed);
  const sizeFactor = useSyncExternalStore(subscribeSpeed, getSizeFactor);
  const started = useRef(new Set<string>());

  useEffect(() => {
    const todo = files.filter((f) => kindOf(f) === "video" && !started.current.has(fileKey(f)));
    if (!todo.length) return;
    todo.forEach((f) => started.current.add(fileKey(f)));
    (async () => {
      for (const f of todo) {
        let info: VideoInfo | null = null;
        try {
          info = await probeInfo(f);
        } catch (e) {
          console.warn("Couldn't read video info", f.name, e);
        }
        setInfos((m) => ({ ...m, [fileKey(f)]: info }));
      }
    })();
  }, [files]);

  return { infos, speed, sizeFactor };
}
