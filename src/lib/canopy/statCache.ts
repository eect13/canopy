import { useEffect, useState } from "react";
import { normStatKey } from "./sort.ts";
import type { EntryStat } from "./types.ts";
import { runningInWindowsApp, statEntries } from "./windows.ts";

const MAX_CACHE = 500;
const cache = new Map<string, EntryStat>();
let lastDiskVersion = -1;

function pruneIfNeeded() {
  if (cache.size <= MAX_CACHE) return;
  const drop = Math.floor(MAX_CACHE / 4);
  let i = 0;
  for (const key of cache.keys()) {
    cache.delete(key);
    i += 1;
    if (i >= drop) break;
  }
}

function readSnapshot(paths: string[]): Record<string, EntryStat> {
  const out: Record<string, EntryStat> = {};
  for (const p of paths) {
    const k = normStatKey(p);
    const hit = cache.get(k);
    if (hit) out[k] = hit;
  }
  return out;
}

export function useEntryStats(paths: string[], enabled: boolean, diskVersion: number): Record<string, EntryStat> {
  const isWindows = runningInWindowsApp();
  const pathKey = enabled && isWindows ? paths.map(normStatKey).filter(Boolean).sort().join("\n") : "";
  const [stats, setStats] = useState<Record<string, EntryStat>>({});

  useEffect(() => {
    if (!enabled || !isWindows || !pathKey) return;
    if (diskVersion !== lastDiskVersion) {
      cache.clear();
      lastDiskVersion = diskVersion;
    }
    const uniqueRaw: string[] = [];
    const missing: string[] = [];
    const seen = new Set<string>();
    for (const p of paths) {
      const k = normStatKey(p);
      if (!k || seen.has(k)) continue;
      if (k.startsWith("http://") || k.startsWith("https://") || k.startsWith("ms-settings:") || k.startsWith("ms-screenclip:") || k.startsWith("shell:")) {
        continue;
      }
      seen.add(k);
      uniqueRaw.push(p);
      if (!cache.has(k)) missing.push(p);
    }

    setStats(readSnapshot(uniqueRaw));
    if (missing.length === 0) return;

    let cancelled = false;
    void statEntries(missing).then((res) => {
      if (cancelled) return;
      for (const [k, v] of Object.entries(res)) {
        cache.set(k, v);
      }
      pruneIfNeeded();
      setStats(readSnapshot(uniqueRaw));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, isWindows, pathKey, diskVersion]);

  return stats;
}
