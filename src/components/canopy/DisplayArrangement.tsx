import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { Monitor, Star } from "lucide-react";
import { DISPLAY_PRESETS } from "@/lib/canopy/layout";
import { useCanopy } from "@/lib/canopy/store";
import type { Display } from "@/lib/canopy/types";
import { runningInWindowsApp } from "@/lib/canopy/windows";

const CANVAS_H = 196;
const PAD = 20;

export function DisplayArrangement() {
  const displays = useCanopy((state) => state.displays);
  const displayId = useCanopy((state) => state.displayId);
  const pages = useCanopy((state) => state.pages);
  const pageId = useCanopy((state) => state.pageId);
  const page = pages.find((p) => p.id === pageId) ?? pages[0];
  const stageRef = useRef<HTMLDivElement>(null);
  const isWindows = runningInWindowsApp();

  const bounds = displays.reduce(
    (acc, d) => {
      const x = d.x ?? 0;
      const y = d.y ?? 0;
      return {
        minX: Math.min(acc.minX, x),
        minY: Math.min(acc.minY, y),
        maxX: Math.max(acc.maxX, x + d.width),
        maxY: Math.max(acc.maxY, y + d.height),
      };
    },
    { minX: 0, minY: 0, maxX: 1920, maxY: 1080 },
  );

  const totalW = Math.max(1200, bounds.maxX - bounds.minX);
  const totalH = Math.max(800, bounds.maxY - bounds.minY);
  const stageW = 680;
  const mapScale = Math.min((stageW - PAD * 2) / totalW, (CANVAS_H - PAD * 2) / totalH);
  const offsetX = (stageW - totalW * mapScale) / 2 - bounds.minX * mapScale;
  const offsetY = (CANVAS_H - totalH * mapScale) / 2 - bounds.minY * mapScale;

  function onMonitorPointerDown(event: ReactPointerEvent<HTMLButtonElement>, display: Display) {
    if (event.button !== 0) return;
    useCanopy.getState().setDisplay(display.id);
    if (displays.length < 2) return;
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const originX = display.x ?? 0;
    const originY = display.y ?? 0;
    const stageRect = stageRef.current?.getBoundingClientRect();
    const liveScale = stageRect ? mapScale * (stageRect.width / stageW) : mapScale;

    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / liveScale;
      const dy = (ev.clientY - startY) / liveScale;
      let nextX = Math.round((originX + dx) / 40) * 40;
      let nextY = Math.round((originY + dy) / 40) * 40;
      for (const other of useCanopy.getState().displays) {
        if (other.id === display.id) continue;
        const ox = other.x ?? 0;
        const oy = other.y ?? 0;
        if (Math.abs(nextX - (ox + other.width)) < 140) nextX = ox + other.width;
        else if (Math.abs(nextX + display.width - ox) < 140) nextX = ox - display.width;
        else if (Math.abs(nextX - ox) < 100) nextX = ox;
        if (Math.abs(nextY - oy) < 100) nextY = oy;
        else if (Math.abs(nextY + display.height - (oy + other.height)) < 100) nextY = oy + other.height - display.height;
      }
      useCanopy.getState().updateDisplayPosition(display.id, nextX, nextY);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">
          {displays.length > 1
            ? "Click to select a monitor, or drag screens to match your real desk layout."
            : "Single-monitor mode is active. Pick a multi-monitor preset anytime."}
        </p>
        {isWindows && (
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-bg px-3 text-xs text-accent hover:bg-surface-2"
            onClick={() => void useCanopy.getState().detectWindowsMonitors()}
          >
            <Monitor className="size-3.5" />
            Detect Windows monitors
          </button>
        )}
      </div>

      <div
        ref={stageRef}
        className="relative w-full overflow-hidden rounded-xl border border-line bg-bg/80"
        style={{ height: CANVAS_H }}
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage: "radial-gradient(circle, currentColor 1px, transparent 1px)",
            backgroundSize: "18px 18px",
          }}
        />
        <svg viewBox={`0 0 ${stageW} ${CANVAS_H}`} className="h-full w-full" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          <rect x="0" y="0" width={stageW} height={CANVAS_H} fill="transparent" />
        </svg>
        <div className="absolute inset-0">
          {displays.map((d, idx) => {
            const active = d.id === displayId;
            const leftPct = (((d.x ?? 0) * mapScale + offsetX) / stageW) * 100;
            const topPct = (((d.y ?? 0) * mapScale + offsetY) / CANVAS_H) * 100;
            const widthPct = ((d.width * mapScale) / stageW) * 100;
            const heightPct = ((d.height * mapScale) / CANVAS_H) * 100;
            const count = page?.places.filter((p) => p.displayId === d.id).length ?? 0;
            return (
              <button
                key={d.id}
                type="button"
                aria-label={`Select ${d.name} (${d.width}×${d.height})`}
                onPointerDown={(event) => onMonitorPointerDown(event, d)}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${Math.max(12, widthPct)}%`,
                  height: `${Math.max(24, heightPct)}%`,
                }}
                className={
                  (active
                    ? "border-accent bg-accent/20 text-fg shadow-lg ring-2 ring-accent/40 z-20 "
                    : "border-line bg-surface/90 text-fg/85 hover:border-fg/40 z-10 ") +
                  (displays.length > 1 ? "cursor-grab active:cursor-grabbing " : "cursor-pointer ") +
                  "absolute flex flex-col items-center justify-center rounded-lg border-2 px-2 text-center transition-colors"
                }
              >
                <span className="inline-flex items-center gap-1 text-base font-semibold leading-none">
                  {idx + 1}
                  {d.primary && <Star className="size-3 fill-accent text-accent" aria-label="Primary display" />}
                </span>
                <span className="mt-1 max-w-full truncate text-[11px] font-medium">{d.name}</span>
                <span className="text-[10px] text-muted">
                  {d.width}×{d.height} · {count} {count === 1 ? "fence" : "fences"}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-medium tracking-wide text-muted uppercase">Presets</span>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {DISPLAY_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              title={preset.description}
              onClick={() => useCanopy.getState().applyDisplayPreset(preset.id)}
              className="h-8 truncate rounded-full border border-line bg-bg px-2.5 text-xs text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
