import { useEffect, useState } from "react";
import { getFileIcons, runningInWindowsApp } from "./windows.ts";

const MAX_CACHE_ENTRIES = 400;
const cache = new Map<string, string | null>();
const pendingPaths = new Set<string>();
const listeners = new Map<string, Set<(url: string | null) => void>>();
let flushScheduled = false;

function setCached(path: string, url: string | null) {
  if (cache.has(path)) {
    cache.delete(path);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(path, url);
}

function looksLikeLocalPath(target: string): boolean {
  const t = target.trim();
  if (!t || /^https?:\/\//i.test(t) || /^ms-settings:/i.test(t)) return false;
  return /^[a-zA-Z]:[\\/]/.test(t) || t.startsWith("\\\\") || t.toLowerCase().endsWith(".exe");
}

function flushBatch() {
  flushScheduled = false;
  if (pendingPaths.size === 0) return;
  const all = Array.from(pendingPaths);
  pendingPaths.clear();
  // Stream icons in small chunks of 12 so fences paint instantly on 4K desktops
  for (let i = 0; i < all.length; i += 12) {
    const batch = all.slice(i, i + 12);
    void getFileIcons(batch).then((map) => {
      for (const path of batch) {
        const url = map[path] ?? null;
        setCached(path, url);
        const subs = listeners.get(path);
        if (subs) {
          for (const fn of subs) fn(url);
        }
      }
    });
  }
}

function requestIcon(path: string) {
  if (cache.has(path) || pendingPaths.has(path)) return;
  pendingPaths.add(path);
  if (!flushScheduled) {
    flushScheduled = true;
    queueMicrotask(flushBatch);
  }
}

export function useWindowsIcon(path: string | null | undefined): string | null {
  const key = path?.trim() ?? "";
  const eligible = runningInWindowsApp() && looksLikeLocalPath(key);
  const [icon, setIcon] = useState<string | null>(() => (eligible ? (cache.get(key) ?? null) : null));

  useEffect(() => {
    if (!eligible) {
      setIcon(null);
      return;
    }
    if (cache.has(key)) {
      setIcon(cache.get(key) ?? null);
      return;
    }
    let set = listeners.get(key);
    if (!set) {
      set = new Set();
      listeners.set(key, set);
    }
    const handler = (url: string | null) => setIcon(url);
    set.add(handler);
    requestIcon(key);
    return () => {
      set?.delete(handler);
      if (set && set.size === 0) listeners.delete(key);
    };
  }, [eligible, key]);

  return eligible ? (cache.has(key) ? (cache.get(key) ?? null) : icon) : null;
}
