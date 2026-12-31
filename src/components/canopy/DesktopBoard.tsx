import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { useCanopy } from "@/lib/canopy/store";
import { applyAccentCss } from "@/lib/canopy/tints";
import type { WindowsWallpaperInfo } from "@/lib/canopy/types";
import { getWindowsWallpaper, listenTauriEvent } from "@/lib/canopy/windows";
import { Desk } from "./Desk";

export function DesktopBoard({ displayId }: { displayId: string }) {
  const status = useCanopy((state) => state.status);
  const lastDeletedPlace = useCanopy((state) => state.lastDeletedPlace);
  const accentColor = useCanopy((state) => state.appearance.accentColor);
  const performanceMode = useCanopy((state) => state.performanceMode);
  const liveWallpaperBlur = useCanopy((state) => state.appearance.liveWallpaperBlur && !state.performanceMode);
  const needsLiveBlur = useCanopy(
    (state) =>
      !state.performanceMode &&
      state.appearance.liveWallpaperBlur &&
      (state.appearance.blurPx > 0 || state.pages.some((p) => p.places.some((pl) => (pl.blurPx ?? 0) > 0))),
  );
  const [liveWallpaper, setLiveWallpaper] = useState<WindowsWallpaperInfo | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [toastText, setToastText] = useState("");
  const [toastVisible, setToastVisible] = useState(false);
  const lastFocusRefreshRef = useRef(0);

  const refreshWallpaper = useCallback(
    async (force: boolean) => {
      if (!liveWallpaperBlur) {
        setLiveWallpaper(null);
        return;
      }
      const info = await getWindowsWallpaper(force);
      setLiveWallpaper(info);
    },
    [liveWallpaperBlur],
  );

  useEffect(() => {
    if (!needsLiveBlur) {
      if (!liveWallpaperBlur) setLiveWallpaper(null);
      return;
    }
    let cancel = false;
    void getWindowsWallpaper(false).then((info) => {
      if (!cancel) setLiveWallpaper(info);
    });
    return () => {
      cancel = true;
    };
  }, [needsLiveBlur, liveWallpaperBlur]);

  useEffect(() => {
    if (!needsLiveBlur) return;
    let resizeTimer: number | null = null;
    const onResize = () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        void refreshWallpaper(true);
      }, 250);
    };
    const onFocusOrVisible = () => {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < 3000) return;
      lastFocusRefreshRef.current = now;
      void refreshWallpaper(true);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [needsLiveBlur, refreshWallpaper]);

  useEffect(() => {
    applyAccentCss(accentColor);
  }, [accentColor]);

  useEffect(() => {
    document.documentElement.dataset.performance = performanceMode ? "true" : "false";
  }, [performanceMode]);

  useEffect(() => {
    if (!status) {
      setToastVisible(false);
      return;
    }
    setToastText(status);
    setToastVisible(true);
    const ms = status.startsWith("Deleted ") ? 4500 : 2800;
    const hideTimer = window.setTimeout(() => {
      setToastVisible(false);
    }, ms);
    const clearTimer = window.setTimeout(() => {
      setToastText("");
    }, ms + 550);
    return () => {
      window.clearTimeout(hideTimer);
      window.clearTimeout(clearTimer);
    };
  }, [status]);

  useEffect(() => {
    let cancelled = false;
    void useCanopy
      .getState()
      .hydrateAsync()
      .finally(() => {
        if (!cancelled) setHydrated(true);
      });
    const unsubs: Array<() => void> = [];
    const add = (promise: Promise<() => void>) => {
      void promise.then((fn) => {
        if (cancelled) fn();
        else unsubs.push(fn);
      });
    };

    add(listenTauriEvent<void>("canopy:state-sync", () => void useCanopy.getState().hydrateAsync({ fileOnly: true })));
    add(listenTauriEvent<void>("canopy:disk-dirty", () => useCanopy.getState().bumpDisk()));
    add(
      listenTauriEvent<void>("canopy:wallpaper-changed", () => {
        if (useCanopy.getState().appearance.liveWallpaperBlur) {
          void getWindowsWallpaper(true).then((info) => setLiveWallpaper(info));
        }
      }),
    );
    add(
      listenTauriEvent<{ paths: string[]; x: number; y: number }>("canopy:os-drop", (payload) => {
        if (!payload?.paths?.length) return;
        const el = document.elementFromPoint(payload.x, payload.y);
        const store = useCanopy.getState();
        if (el?.closest("[data-recycle-bin]")) {
          void store.recycleDiskPaths(payload.paths);
          return;
        }
        const hitPlaceId = el?.closest("[data-place-id]")?.getAttribute("data-place-id");
        if (hitPlaceId) {
          void store.handleOsDrop(payload.paths, hitPlaceId);
          return;
        }
        const page = store.pages.find((p) => p.id === store.pageId) ?? store.pages[0];
        const fallbackApps =
          page?.places.find((p) => p.displayId === displayId && p.kind === "apps") ??
          page?.places.find((p) => p.kind === "apps");
        if (fallbackApps) {
          void store.handleOsDrop(payload.paths, fallbackApps.id);
        } else {
          store.addPlace("apps", { x: payload.x, y: payload.y }, displayId);
          const after = useCanopy.getState();
          const created = after.pages.find((p) => p.id === after.pageId)?.places.at(-1);
          if (created) void after.handleOsDrop(payload.paths, created.id);
        }
      }),
    );

    return () => {
      cancelled = true;
      for (const fn of unsubs) fn();
    };
  }, [displayId]);

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-transparent">
      {hydrated && (
        <Desk
          showPages
          liveDesktop
          displayIdOverride={displayId}
          liveWallpaper={liveWallpaper}
          onRefreshWallpaper={() => void refreshWallpaper(true)}
        />
      )}
      {toastText && (
        <div
          role="status"
          aria-live="polite"
          aria-hidden={!toastVisible}
          className={
            "fixed bottom-5 left-1/2 z-50 flex max-w-md -translate-x-1/2 items-center gap-2.5 rounded-full border border-line bg-bg/92 px-4 py-1.5 text-xs text-fg shadow-xl backdrop-blur-md transition-all duration-500 " +
            (toastVisible ? "pointer-events-auto translate-y-0 opacity-100" : "pointer-events-none translate-y-1 opacity-0")
          }
        >
          <span className="truncate">{toastText}</span>
          {lastDeletedPlace && toastText.startsWith("Deleted ") && (
            <button
              type="button"
              onClick={() => {
                useCanopy.getState().undoRemovePlace();
                setToastVisible(false);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-medium text-accent-ink hover:opacity-90"
            >
              <RotateCcw className="size-3" />
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
