import { useEffect, useRef, useState } from "react";
import { ChevronUp, Lock, MoreHorizontal, RotateCcw } from "lucide-react";
import { iconGridGapClass, iconGridStyle, iconLabelClass } from "@/lib/canopy/format";
import { useCanopy } from "@/lib/canopy/store";
import { ACCENT_PRESETS, APPEARANCE_THEMES, buildBackdropFilter, buildPanelBackground, TINTS, tintOf } from "@/lib/canopy/tints";
import type { Appearance, BorderStyle, GridDensity, LabelSize, ShadowDepth, TitleAlign, TitleSize, WindowsWallpaperInfo } from "@/lib/canopy/types";
import { getWindowsWallpaper, listenTauriEvent, runningInWindowsApp } from "@/lib/canopy/windows";
import { FileIcon } from "./FileIcon";
import { Button, Switch } from "./ui";

const MAX_WALLPAPER_BYTES = 2.5 * 1024 * 1024;

function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span>{label}</span>
      <div className="inline-flex flex-wrap rounded-lg border border-line bg-bg p-0.5" role="group" aria-label={label}>
        {options.map((opt) => (
          <button
            key={String(opt.value)}
            type="button"
            aria-pressed={value === opt.value}
            className={
              (value === opt.value
                ? "bg-surface-2 text-fg font-medium ring-1 ring-white/12 "
                : "text-muted hover:text-fg ") +
              "h-7 rounded-md px-2.5 text-xs transition-colors"
            }
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AppearanceView() {
  const appearance = useCanopy((state) => state.appearance);
  const iconSize = useCanopy((state) => state.iconSize);
  const wallpaper = useCanopy((state) => state.wallpaper);
  const customWallpaper = useCanopy((state) => state.customWallpaper);
  const privacyMode = useCanopy((state) => state.privacyMode);
  const performanceMode = useCanopy((state) => state.performanceMode);
  const isWindows = runningInWindowsApp();
  const [previewBackdrop, setPreviewBackdrop] = useState<"photo" | "bright" | "plain">("photo");
  const [winWallpaper, setWinWallpaper] = useState<WindowsWallpaperInfo | null>(null);
  const tempUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
    return () => {
      if (tempUrlRef.current) {
        URL.revokeObjectURL(tempUrlRef.current);
        tempUrlRef.current = null;
      }
    };
  }, []);

  function patch(next: Partial<Appearance>) {
    useCanopy.getState().patchAppearance(next);
  }

  function onPickWallpaper(file: File) {
    if (tempUrlRef.current) {
      URL.revokeObjectURL(tempUrlRef.current);
      tempUrlRef.current = null;
    }
    if (file.size <= MAX_WALLPAPER_BYTES) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          useCanopy.getState().setCustomWallpaper(reader.result);
          useCanopy.setState({ status: "Wallpaper saved." });
        }
      };
      reader.readAsDataURL(file);
      return;
    }
    const url = URL.createObjectURL(file);
    tempUrlRef.current = url;
    document.documentElement.style.setProperty("--desk-image", `url("${url}")`);
    useCanopy.getState().setWallpaper("photo");
    useCanopy.setState({ status: "Wallpaper applied for this session (over 2.5 MB)." });
  }

  const sampleTint = tintOf(appearance.defaultTint);
  const sampleBg = buildPanelBackground(
    appearance.defaultTint,
    appearance.opacity,
    appearance.tintStrength,
    appearance.customTintColor,
  );
  const effectivePreviewBlur = performanceMode ? 0 : appearance.blurPx;
  const sampleBackdropCss = buildBackdropFilter(effectivePreviewBlur);
  const borderCls =
    appearance.borderStyle === "none"
      ? "border border-transparent"
      : appearance.borderStyle === "crisp"
        ? "border border-white/25"
        : appearance.borderStyle === "accent"
          ? "border border-accent/65"
          : "border border-line/80";
  const shadowCls =
    appearance.shadow === "none" ? "" : appearance.shadow === "deep" ? "shadow-2xl" : "shadow-lg";
  const isMinimalHeader = appearance.headerStyle === "minimal";
  const headerCls =
    appearance.headerStyle === "filled"
      ? "border-b border-white/12 bg-bg/45"
      : appearance.headerStyle === "autohide"
        ? "opacity-25 group-hover/preview:opacity-100 transition-opacity"
        : isMinimalHeader
          ? "bg-transparent"
          : "border-b border-white/8";
  const titleSizeCls =
    appearance.titleSize === "compact" ? "text-xs" : appearance.titleSize === "large" ? "text-base" : "text-sm";
  const previewIconBox = iconSize === "small" ? "size-5" : iconSize === "large" ? "size-10" : "size-7";
  const labelCls = iconLabelClass(appearance);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-fg">Appearance</h1>
          <p className="mt-1 text-sm text-muted">
            Customize fence glass, borders, colors, and icon density.
          </p>
        </div>
        <Button
          className="h-9 px-3.5 text-xs"
          onClick={() => useCanopy.getState().resetAppearance()}
        >
          <RotateCcw className="size-3.5" />
          Reset Look
        </Button>
      </header>

      {performanceMode && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/40 bg-accent/10 px-4 py-3 text-xs text-fg"
        >
          <span>
            <strong className="font-medium text-accent">Performance Mode is active</strong> — live desktop blur and animations are paused.
          </span>
          <Button
            className="h-8 shrink-0 px-3 text-xs"
            onClick={() => useCanopy.getState().setPerformanceMode(false)}
          >
            Turn Off Performance Mode
          </Button>
        </div>
      )}

      <section className="rounded-xl border border-line bg-surface p-4">
        <h2 className="text-xs font-medium tracking-wider text-muted uppercase">1-Click Themes</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {APPEARANCE_THEMES.map((theme) => (
            <button
              key={theme.id}
              type="button"
              onClick={() => useCanopy.getState().applyAppearanceTheme(theme.patch, theme.label)}
              className="flex flex-col items-start rounded-lg border border-line bg-bg/70 px-3 py-2.5 text-left transition-colors hover:border-accent/60 hover:bg-surface-2"
            >
              <span className="text-xs font-medium text-fg">{theme.label}</span>
              <span className="mt-0.5 text-[11px] leading-snug text-muted">{theme.description}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_23rem]">
        <div className="flex flex-col gap-4">
          <section className="rounded-xl border border-line bg-surface p-5">
            <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Transparency &amp; Glass</h2>
            <div className="mt-4 grid gap-4">
              <div className="grid gap-1.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span>Panel opacity</span>
                  <div className="flex items-center gap-1">
                    {([0, 50, 100] as const).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => patch({ opacity: preset })}
                        className={
                          (appearance.opacity === preset
                            ? "border-accent/60 bg-accent/15 text-accent "
                            : "border-line bg-bg text-muted hover:text-fg ") +
                          "rounded-full border px-2 py-0.5 text-[10px]"
                        }
                      >
                        {preset === 0 ? "0% Clear" : preset === 50 ? "50% Glass" : "100% Solid"}
                      </button>
                    ))}
                    <span className="w-9 text-right text-xs font-medium text-fg">{appearance.opacity}%</span>
                  </div>
                </div>
                <input
                  aria-label="Panel opacity"
                  type="range"
                  min={0}
                  max={100}
                  value={appearance.opacity}
                  onChange={(event) => patch({ opacity: Number(event.target.value) })}
                  className="accent-accent"
                />
                {appearance.opacity >= 95 && appearance.blurPx > 0 && (
                  <p className="text-[11px] text-muted">Solid opacity hides backdrop blur behind the fence.</p>
                )}
              </div>

              <div className="grid gap-1.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>Backdrop blur</span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { label: "Off", px: 0 },
                        { label: "Subtle", px: 6 },
                        { label: "Frosted", px: 16 },
                        { label: "Heavy", px: 32 },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        aria-pressed={appearance.blurPx === opt.px}
                        onClick={() => patch({ blurPx: opt.px })}
                        className={
                          (appearance.blurPx === opt.px
                            ? "border-accent/60 bg-accent/15 text-accent "
                            : "border-line bg-bg text-muted hover:text-fg ") +
                          "rounded-full border px-2 py-0.5 text-[10px]"
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                    <span className="w-10 text-right text-xs font-medium text-fg">{appearance.blurPx}px</span>
                  </div>
                </div>
                <input
                  aria-label="Backdrop blur strength"
                  type="range"
                  min={0}
                  max={40}
                  value={appearance.blurPx}
                  onChange={(event) => patch({ blurPx: Number(event.target.value) })}
                  className="accent-accent"
                />
              </div>

              <div className="grid gap-1.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>Corner radius</span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { label: "Sharp", px: 4 },
                        { label: "Rounded", px: 10 },
                        { label: "Soft", px: 16 },
                        { label: "Pill", px: 24 },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        aria-pressed={appearance.radiusPx === opt.px}
                        onClick={() => patch({ radiusPx: opt.px })}
                        className={
                          (appearance.radiusPx === opt.px
                            ? "border-accent/60 bg-accent/15 text-accent "
                            : "border-line bg-bg text-muted hover:text-fg ") +
                          "rounded-full border px-2 py-0.5 text-[10px]"
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                    <span className="w-10 text-right text-xs font-medium text-fg">{appearance.radiusPx}px</span>
                  </div>
                </div>
                <input
                  aria-label="Corner radius"
                  type="range"
                  min={0}
                  max={28}
                  value={appearance.radiusPx}
                  onChange={(event) => patch({ radiusPx: Number(event.target.value) })}
                  className="accent-accent"
                />
              </div>

              <Segmented<BorderStyle>
                label="Border style"
                value={appearance.borderStyle}
                options={[
                  { value: "none", label: "None" },
                  { value: "hairline", label: "Hairline" },
                  { value: "crisp", label: "Crisp" },
                  { value: "accent", label: "Accent" },
                ]}
                onChange={(borderStyle) => patch({ borderStyle })}
              />

              <Segmented<ShadowDepth>
                label="Shadow depth"
                value={appearance.shadow}
                options={[
                  { value: "none", label: "None" },
                  { value: "soft", label: "Soft" },
                  { value: "deep", label: "Deep" },
                ]}
                onChange={(shadow) => patch({ shadow })}
              />

              <div className="border-t border-line/60 pt-3">
                <Switch
                  checked={appearance.liveWallpaperBlur}
                  label="Live desktop wallpaper glass blur (turn off for animated video wallpapers)"
                  onClick={() => patch({ liveWallpaperBlur: !appearance.liveWallpaperBlur })}
                />
              </div>

              <div className="border-t border-line/60 pt-3">
                <Switch
                  checked={appearance.chameleon}
                  label="Chameleon auto-fade (fade panels when idle, brighten on hover)"
                  onClick={() => patch({ chameleon: !appearance.chameleon })}
                />
                {appearance.chameleon && (
                  <label className="mt-2 grid gap-1.5 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted">Idle fade opacity</span>
                      <span className="text-xs text-muted">{appearance.chameleonIdle}%</span>
                    </div>
                    <input
                      aria-label="Idle fade opacity"
                      type="range"
                      min={0}
                      max={80}
                      value={appearance.chameleonIdle}
                      onChange={(event) => patch({ chameleonIdle: Number(event.target.value) })}
                      className="accent-accent"
                    />
                  </label>
                )}
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-5">
            <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Color, Accent &amp; Tint</h2>
            <div className="mt-4 grid gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>App accent color</span>
                <div className="flex items-center gap-2">
                  {ACCENT_PRESETS.map((item) => {
                    const active = appearance.accentColor === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-label={`Accent ${item.label}`}
                        title={item.label}
                        className={"size-6 rounded-full border " + (active ? "scale-110 border-fg ring-2 ring-fg/60" : "border-white/25")}
                        style={{ background: item.color }}
                        onClick={() => patch({ accentColor: item.id })}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>Default tint for new fences</span>
                <div className="flex items-center gap-2">
                  {TINTS.map((item) => {
                    const active = appearance.defaultTint === item.id && !appearance.customTintColor;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-label={item.label}
                        title={item.label}
                        className={"size-6 rounded-full border " + (active ? "scale-110 border-fg ring-2 ring-fg/60" : "border-white/25")}
                        style={{ background: item.swatch }}
                        onClick={() => patch({ defaultTint: item.id, customTintColor: "" })}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <span>Custom hex tint</span>
                  <p className="text-xs text-muted">Blends softly over dark glass so white labels stay readable.</p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    aria-label="Custom tint color"
                    type="color"
                    value={appearance.customTintColor || "#182016"}
                    onChange={(event) => patch({ customTintColor: event.target.value })}
                    className="h-8 w-10 cursor-pointer rounded border border-line bg-bg p-0.5"
                  />
                  {appearance.customTintColor && (
                    <Button className="h-8 px-2.5 text-xs" onClick={() => patch({ customTintColor: "" })}>
                      Clear
                    </Button>
                  )}
                </div>
              </div>

              <label className="grid gap-1.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <span>Tint strength</span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-bg px-2 py-0.5 text-[10px] text-muted">
                      <span
                        className="size-2 rounded-full border border-white/25"
                        style={{ background: appearance.customTintColor || sampleTint.swatch }}
                      />
                      {appearance.customTintColor || sampleTint.label}
                    </span>
                  </span>
                  <span className="text-xs font-medium text-fg">{appearance.tintStrength}%</span>
                </div>
                <input
                  aria-label="Tint strength"
                  type="range"
                  min={0}
                  max={80}
                  value={appearance.tintStrength}
                  onChange={(event) => patch({ tintStrength: Number(event.target.value) })}
                  className="accent-accent"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-3">
                <p className="text-xs text-muted">Push the selected default tint to every existing fence.</p>
                <Button className="h-8 px-3 text-xs" onClick={() => useCanopy.getState().applyTintToAllPlaces()}>
                  Apply tint to all fences
                </Button>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-5">
            <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Headers, Icons &amp; Typography</h2>
            <div className="mt-4 grid gap-4">
              <Segmented
                label="Header style"
                value={appearance.headerStyle}
                options={[
                  { value: "subtle", label: "Subtle" },
                  { value: "filled", label: "Filled" },
                  { value: "autohide", label: "Autohide" },
                  { value: "minimal", label: "Minimal" },
                ]}
                onChange={(headerStyle) => patch({ headerStyle })}
              />

              <Segmented<TitleAlign>
                label="Title alignment"
                value={appearance.titleAlign}
                options={[
                  { value: "left", label: "Left" },
                  { value: "center", label: "Center" },
                  { value: "right", label: "Right" },
                ]}
                onChange={(titleAlign) => patch({ titleAlign })}
              />

              <Segmented<TitleSize>
                label="Title size"
                value={appearance.titleSize}
                options={[
                  { value: "compact", label: "Compact" },
                  { value: "normal", label: "Normal" },
                  { value: "large", label: "Large" },
                ]}
                onChange={(titleSize) => patch({ titleSize })}
              />

              <div className="border-t border-line/60 pt-3 grid gap-4">
                <Segmented
                  label="Icon theme"
                  value={appearance.iconTheme}
                  options={[
                    { value: "windows", label: "Windows Native" },
                    { value: "canopy", label: "Canopy Theme" },
                  ]}
                  onChange={(iconTheme) => patch({ iconTheme })}
                />

                <Segmented
                  label="Icon size"
                  value={iconSize}
                  options={[
                    { value: "small", label: "Small" },
                    { value: "medium", label: "Medium" },
                    { value: "large", label: "Large" },
                  ]}
                  onChange={(size) => useCanopy.getState().setIconSize(size)}
                />

                <Segmented<GridDensity>
                  label="Grid density"
                  value={appearance.gridDensity}
                  options={[
                    { value: "compact", label: "Compact" },
                    { value: "balanced", label: "Balanced" },
                    { value: "airy", label: "Airy" },
                  ]}
                  onChange={(gridDensity) => patch({ gridDensity })}
                />

                <Segmented<LabelSize>
                  label="Label size"
                  value={appearance.labelSize}
                  options={[
                    { value: "sm", label: "10px" },
                    { value: "md", label: "11px" },
                    { value: "lg", label: "12px" },
                  ]}
                  onChange={(labelSize) => patch({ labelSize })}
                />

                <Segmented<1 | 2>
                  label="Label lines"
                  value={appearance.labelLines}
                  options={[
                    { value: 1, label: "1 line" },
                    { value: 2, label: "2 lines" },
                  ]}
                  onChange={(labelLines) => patch({ labelLines })}
                />

                <Switch
                  checked={appearance.labelShadow}
                  label="Text drop shadow on icon labels"
                  onClick={() => patch({ labelShadow: !appearance.labelShadow })}
                />
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-5">
            <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Preview Wallpaper</h2>
            <p className="mt-1 text-xs text-muted">Preview backdrop only; your Windows wallpaper is unchanged.</p>
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Wallpaper"
                value={wallpaper === "plain" ? "plain" : "photo"}
                onChange={(event) => useCanopy.getState().setWallpaper(event.target.value === "plain" ? "plain" : "photo")}
                className="h-9 rounded-lg border border-line bg-bg px-3 text-xs"
              >
                <option value="photo">Default Photo</option>
                <option value="plain">Plain Gradient</option>
              </select>
              <Button className="h-9 px-3.5 text-xs" onClick={() => fileInputRef.current?.click()}>
                Choose Image…
              </Button>
              <input
                ref={fileInputRef}
                aria-label="Desktop background"
                type="file"
                accept="image/*"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) onPickWallpaper(file);
                }}
                className="sr-only"
              />
              {customWallpaper && (
                <Button className="h-9 px-3 text-xs" onClick={() => useCanopy.getState().setCustomWallpaper("")}>
                  Reset
                </Button>
              )}
            </div>
          </section>
        </div>

        <aside className="flex flex-col gap-3">
          <div className="sticky top-6 rounded-xl border border-line bg-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium tracking-wider text-muted uppercase">Live Preview</span>
              <div className="flex items-center gap-1" role="group" aria-label="Preview backdrop">
                {(["photo", "bright", "plain"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={previewBackdrop === mode}
                    onClick={() => setPreviewBackdrop(mode)}
                    className={
                      (previewBackdrop === mode
                        ? "border-accent/60 bg-accent/15 text-accent "
                        : "border-line bg-bg text-muted hover:text-fg ") +
                      "rounded-full border px-2 py-0.5 text-[10px] capitalize"
                    }
                  >
                    {mode === "photo" && isWindows ? "Windows" : mode}
                  </button>
                ))}
              </div>
            </div>
            <div
              className={
                "grid min-h-72 place-items-center overflow-hidden rounded-xl border border-line/70 p-4 " +
                (previewBackdrop === "photo"
                  ? isWindows && winWallpaper
                    ? ""
                    : wallpaper === "photo"
                      ? "workspace-wallpaper-photo"
                      : "workspace-wallpaper-plain"
                  : previewBackdrop === "plain"
                    ? "workspace-wallpaper-plain"
                    : "")
              }
              style={
                previewBackdrop === "bright"
                  ? { background: "linear-gradient(135deg, #d8ecff 0%, #f5f2e6 52%, #cfe0d4 100%)" }
                  : previewBackdrop === "photo" && isWindows && winWallpaper
                    ? winWallpaper.dataUrl
                      ? {
                          backgroundColor: winWallpaper.backgroundColor,
                          backgroundImage: `url("${winWallpaper.dataUrl}")`,
                          backgroundSize:
                            winWallpaper.fit === "fit"
                              ? "contain"
                              : winWallpaper.fit === "stretch"
                                ? "100% 100%"
                                : winWallpaper.fit === "center" || winWallpaper.fit === "tile"
                                  ? "auto"
                                  : "cover",
                          backgroundRepeat: winWallpaper.fit === "tile" ? "repeat" : "no-repeat",
                          backgroundPosition: winWallpaper.fit === "tile" ? "top left" : "center",
                        }
                      : { backgroundColor: winWallpaper.backgroundColor }
                    : undefined
              }
            >
              <div
                className={`group/preview w-full overflow-hidden transition-[opacity,border-color,box-shadow] duration-200 hover:!opacity-100 ${borderCls} ${shadowCls}`}
                style={{
                  background: sampleBg,
                  borderRadius: `${appearance.radiusPx}px`,
                  backdropFilter: sampleBackdropCss,
                  WebkitBackdropFilter: sampleBackdropCss,
                  opacity: appearance.chameleon ? appearance.chameleonIdle / 100 : 1,
                }}
              >
                <div className={`relative flex ${isMinimalHeader ? "h-8" : "h-11"} items-center ${headerCls}`}>
                  <span
                    className={
                      `block w-full truncate font-medium ${titleSizeCls} ` +
                      (isMinimalHeader ? "text-fg/80 group-hover/preview:text-fg transition-colors " : "text-fg ") +
                      (appearance.titleAlign === "center"
                        ? "px-14 text-center"
                        : appearance.titleAlign === "right"
                          ? "pl-14 pr-3 text-right"
                          : "pl-3 pr-14 text-left") +
                      (appearance.labelShadow ? " [text-shadow:0_1px_2px_rgba(0,0,0,0.65)]" : "")
                    }
                  >
                    Documents
                  </span>
                  <div
                    className={
                      "pointer-events-none absolute inset-y-0 flex items-center gap-1 text-fg/65 opacity-0 transition-opacity group-hover/preview:opacity-100 " +
                      (appearance.titleAlign === "right" ? "left-2" : "right-2") +
                      (privacyMode ? " !opacity-100" : "")
                    }
                    aria-hidden="true"
                  >
                    {appearance.titleAlign === "right" ? (
                      <>
                        <MoreHorizontal className="size-3.5" />
                        <ChevronUp className="size-3.5" />
                        {privacyMode && <Lock className="size-3 text-accent" />}
                      </>
                    ) : (
                      <>
                        {privacyMode && <Lock className="size-3 text-accent" />}
                        <ChevronUp className="size-3.5" />
                        <MoreHorizontal className="size-3.5" />
                      </>
                    )}
                  </div>
                </div>
                <div
                  className={`grid p-3 ${iconGridGapClass(appearance.gridDensity)} ` + (privacyMode ? "blur-sm select-none" : "")}
                  style={iconGridStyle(iconSize, appearance.gridDensity)}
                >
                  <div className="flex flex-col items-center gap-1 text-center">
                    <FileIcon kind="dir" name="Projects" box={previewIconBox} />
                    <span className={labelCls}>Projects</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 text-center">
                    <FileIcon kind="file" name="Notes.txt" box={previewIconBox} />
                    <span className={labelCls}>Meeting Notes.txt</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 text-center">
                    <FileIcon kind="file" name="Banner.png" box={previewIconBox} />
                    <span className={labelCls}>Banner.png</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-muted">
              <span>{appearance.customTintColor || sampleTint.label}</span>
              <span>
                {appearance.opacity}% opacity ·{" "}
                {performanceMode ? "Blur paused (Performance Mode)" : `${appearance.blurPx}px blur`} ·{" "}
                {appearance.radiusPx}px radius
              </span>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
              Right-click any fence header to override its look individually.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
