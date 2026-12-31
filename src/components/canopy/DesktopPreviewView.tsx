import { useEffect, useRef, useState } from "react";
import { FolderPlus, LayoutGrid, Lock, Magnet, Pin, Smartphone, Unlock } from "lucide-react";
import { useCanopy } from "@/lib/canopy/store";
import type { WindowsWallpaperInfo } from "@/lib/canopy/types";
import { getWindowsWallpaper, hideMainWindow, listenTauriEvent, runningInWindowsApp } from "@/lib/canopy/windows";
import { Desk } from "./Desk";
import { DisplaySwitcher } from "./DisplaySwitcher";

type ZoomMode = "fit" | 0.75 | 1;

export function DesktopPreviewView() {
  const isWindows = runningInWindowsApp();
  const pages = useCanopy((state) => state.pages);
  const pageId = useCanopy((state) => state.pageId);
  const display = useCanopy((state) => state.displays.find((d) => d.id === state.displayId) ?? state.displays[0]);
  const peekMode = useCanopy((state) => state.peekMode);
  const hideWindowsDesktopIcons = useCanopy((state) => state.hideWindowsDesktopIcons);
  const snap = useCanopy((state) => state.snap);
  const lockLayout = useCanopy((state) => state.lockLayout);
  const [zoom, setZoom] = useState<ZoomMode>("fit");
  const [fitScale, setFitScale] = useState(1);
  const [winWallpaper, setWinWallpaper] = useState<WindowsWallpaperInfo | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isWindows) return;
    let cancel = false;
    void getWindowsWallpaper(false).then((info) => {
      if (!cancel) setWinWallpaper(info);
    });
    let unsub: (() => void) | null = null;
    void listenTauriEvent<void>("canopy:wallpaper-changed", () => {
      void getWindowsWallpaper(true).then((info) => {
        if (!cancel) setWinWallpaper(info);
      });
    }).then((fn) => {
      if (cancel) fn();
      else unsub = fn;
    });
    return () => {
      cancel = true;
      unsub?.();
    };
  }, [isWindows]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !display) return;
    const measure = () => {
      const w = Math.max(200, el.clientWidth - 2);
      const h = Math.max(160, el.clientHeight - 2);
      const scaleX = w / display.width;
      const scaleY = h / display.height;
      setFitScale(Math.min(1, Math.max(0.08, Math.min(scaleX, scaleY))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [display]);

  const effectiveScale = zoom === "fit" ? fitScale : zoom;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-fg">
            {isWindows ? "Desktop Canvas" : "Preview Canvas"}
          </h1>
          <p className="text-xs text-muted">
            {isWindows
              ? "Live mirror of your Windows desktop fences. Right-click and drag empty space to draw a fence."
              : "Right-click and drag empty space to draw a fence."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {isWindows && (
            <>
              <button
                type="button"
                aria-pressed={hideWindowsDesktopIcons}
                className={
                  (hideWindowsDesktopIcons ? "border-accent/50 bg-accent/15 text-accent " : "border-line bg-surface text-fg ") +
                  "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium hover:bg-surface-2"
                }
                onClick={() => void useCanopy.getState().setHideWindowsDesktopIcons(!hideWindowsDesktopIcons)}
              >
                {hideWindowsDesktopIcons ? "Desktop Icons Hidden" : "Hide Desktop Icons"}
              </button>
              <button
                type="button"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-medium text-accent-ink hover:opacity-90"
                onClick={() => {
                  void useCanopy.getState().syncWindowsOverlay();
                  void hideMainWindow();
                }}
              >
                Use on Desktop
              </button>
            </>
          )}
          <button
            type="button"
            aria-pressed={snap}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs hover:bg-surface-2"
            onClick={() => useCanopy.getState().toggleSnap()}
          >
            <Magnet className="size-3.5" />
            {snap ? "Snap" : "Free"}
          </button>
          <button
            type="button"
            aria-pressed={lockLayout}
            className={
              (lockLayout ? "border-accent/50 bg-accent/15 text-accent " : "border-line bg-surface text-fg hover:bg-surface-2 ") +
              "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium"
            }
            onClick={() => useCanopy.getState().toggleLockLayout()}
          >
            {lockLayout ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
            {lockLayout ? "Locked" : "Lock Layout"}
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2">
        <div className="flex flex-wrap items-center gap-3">
          <nav className="flex flex-wrap items-center gap-1.5" aria-label="Preview pages">
            {pages.map((p) => (
              <button
                key={p.id}
                type="button"
                className={
                  (p.id === pageId
                    ? "bg-surface-2 text-fg ring-1 ring-white/15 "
                    : "text-muted hover:bg-surface-2/60 hover:text-fg ") +
                  "h-7 rounded-md px-2.5 text-xs font-medium"
                }
                onClick={() => useCanopy.getState().setPage(p.id)}
              >
                {p.name}
              </button>
            ))}
          </nav>
          <span className="hidden h-4 w-px bg-line sm:inline-block" aria-hidden="true" />
          <DisplaySwitcher compact />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="mr-1 flex items-center rounded-md border border-line bg-bg p-0.5" role="group" aria-label="Preview zoom">
            {(
              [
                { value: "fit" as const, label: "Fit" },
                { value: 0.75 as const, label: "75%" },
                { value: 1 as const, label: "100%" },
              ]
            ).map((opt) => (
              <button
                key={opt.label}
                type="button"
                aria-pressed={zoom === opt.value}
                onClick={() => setZoom(opt.value)}
                className={
                  (zoom === opt.value
                    ? "bg-surface-2 text-fg ring-1 ring-white/15 "
                    : "text-muted hover:text-fg ") +
                  "h-6 rounded-sm px-2 text-[11px] font-medium"
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-bg px-2 text-xs hover:bg-surface-2"
            onClick={() => useCanopy.getState().addPlace("apps")}
          >
            <Smartphone className="size-3 text-accent" />
            App Fence
          </button>
          <button
            type="button"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-bg px-2 text-xs hover:bg-surface-2"
            onClick={() => useCanopy.getState().addPlace("portal")}
          >
            <FolderPlus className="size-3 text-accent" />
            Folder
          </button>
          <button
            type="button"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-bg px-2 text-xs hover:bg-surface-2"
            onClick={() => useCanopy.getState().addPlace("shelf")}
          >
            <Pin className="size-3 text-accent" />
            Pinboard
          </button>
          <button
            type="button"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-bg px-2 text-xs hover:bg-surface-2"
            onClick={() => useCanopy.getState().addTabbedPlace()}
          >
            <LayoutGrid className="size-3 text-accent" />
            Tabbed
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        className={
          "relative flex min-h-0 flex-1 rounded-2xl border border-line bg-[#0f110e] shadow-2xl " +
          (zoom === "fit" ? "items-center justify-center overflow-hidden" : "overflow-auto")
        }
      >
        <div className="relative shrink-0 overflow-hidden rounded-lg shadow-xl">
          <Desk showPages={false} scale={effectiveScale} previewWallpaper={winWallpaper} />
          {!isWindows && peekMode && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-6 bottom-6 z-0 w-[min(22rem,42%)] rounded-lg border border-white/15 bg-[#1b1d19]/90 p-3 opacity-60 shadow-xl"
            >
              <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5 text-[11px] text-muted">
                <span>Open App Window</span>
                <span className="flex items-center gap-2 font-sans text-[10px] leading-none opacity-75">
                  <span>—</span>
                  <span>□</span>
                  <span>×</span>
                </span>
              </div>
              <p className="text-xs leading-relaxed text-fg/75">
                Peek is active — fences stay above open windows.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
