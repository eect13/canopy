import { useEffect, useState } from "react";
import { useCanopy } from "./store.ts";
import { getRecycleBinInfo, runningInWindowsApp, type RecycleBinInfo } from "./windows.ts";

export const RECYCLE_BIN_TARGET = "shell:RecycleBinFolder";

export function isRecycleBinTarget(target: string | undefined): boolean {
  return target?.trim().toLowerCase() === "shell:recyclebinfolder";
}

let cachedInfo: RecycleBinInfo = { items: 0, bytes: 0, icon: null };
const listeners = new Set<(info: RecycleBinInfo) => void>();
let pollTimer: number | null = null;
let inflight = false;

function notifyAll() {
  for (const fn of listeners) {
    fn(cachedInfo);
  }
}

function canPollNow(): boolean {
  if (typeof document === "undefined") return true;
  if (document.visibilityState === "hidden") return false;
  if (document.documentElement.dataset.performance === "true") return false;
  return true;
}

export function refreshRecycleBinInfo(force = false) {
  if (!runningInWindowsApp() || inflight) return;
  if (!force && !canPollNow()) return;
  inflight = true;
  void getRecycleBinInfo()
    .then((next) => {
      cachedInfo = next;
      notifyAll();
    })
    .finally(() => {
      inflight = false;
    });
}

export function useRecycleBinInfo(): RecycleBinInfo {
  const isWindows = runningInWindowsApp();
  const diskVersion = useCanopy((state) => state.diskVersion);
  const [info, setInfo] = useState<RecycleBinInfo>(cachedInfo);

  useEffect(() => {
    if (!isWindows) return;
    const listener = (next: RecycleBinInfo) => setInfo(next);
    listeners.add(listener);
    if (pollTimer === null) {
      pollTimer = window.setInterval(() => refreshRecycleBinInfo(false), 20_000);
    }
    const onWake = () => {
      if (document.visibilityState === "visible") refreshRecycleBinInfo(false);
    };
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    refreshRecycleBinInfo(true);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
      if (listeners.size === 0 && pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };
  }, [isWindows]);

  useEffect(() => {
    if (!isWindows) return;
    refreshRecycleBinInfo(true);
  }, [isWindows, diskVersion]);

  return info;
}
