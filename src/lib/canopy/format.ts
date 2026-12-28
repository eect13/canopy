import type { Appearance, GridDensity, IconSize } from "./types.ts";

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(size >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  return `${(size / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatDay(unix: number): string {
  return new Date(unix * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function iconClass(size: IconSize): string {
  if (size === "small") return "size-4";
  if (size === "large") return "size-12";
  return "size-8";
}

export function iconGridStyle(size: IconSize, density: GridDensity = "balanced"): { gridTemplateColumns: string } {
  if (density === "compact") {
    if (size === "small") return { gridTemplateColumns: "repeat(auto-fill, minmax(62px, 1fr))" };
    if (size === "large") return { gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))" };
    return { gridTemplateColumns: "repeat(auto-fill, minmax(78px, 1fr))" };
  }
  if (density === "airy") {
    if (size === "small") return { gridTemplateColumns: "repeat(auto-fill, minmax(86px, 1fr))" };
    if (size === "large") return { gridTemplateColumns: "repeat(auto-fill, minmax(134px, 1fr))" };
    return { gridTemplateColumns: "repeat(auto-fill, minmax(108px, 1fr))" };
  }
  if (size === "small") return { gridTemplateColumns: "repeat(auto-fill, minmax(72px, 1fr))" };
  if (size === "large") return { gridTemplateColumns: "repeat(auto-fill, minmax(116px, 1fr))" };
  return { gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))" };
}

export function iconGridGapClass(density: GridDensity = "balanced"): string {
  if (density === "compact") return "gap-0.5";
  if (density === "airy") return "gap-2.5";
  return "gap-1.5";
}

export function iconLabelClass(
  appearance: Pick<Appearance, "labelSize" | "labelLines" | "labelShadow">,
): string {
  const sizeCls = appearance.labelSize === "sm" ? "text-[10px]" : appearance.labelSize === "lg" ? "text-xs" : "text-[11px]";
  const linesCls = appearance.labelLines === 1 ? "truncate" : "line-clamp-2 break-words";
  const shadowCls = appearance.labelShadow ? " [text-shadow:0_1px_3px_rgba(0,0,0,0.92)]" : "";
  return `w-full leading-tight text-fg/95 ${sizeCls} ${linesCls}${shadowCls}`;
}
