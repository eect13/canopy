import type { AccentColorId, Appearance, Tint } from "./types.ts";

export const TINTS: Array<{ id: Tint; label: string; wash: string; rgb: [number, number, number]; swatch: string }> = [
  { id: "none", label: "Default", wash: "rgb(18 20 14 / 45%)", rgb: [18, 20, 14], swatch: "#3a4032" },
  { id: "sage", label: "Olive", wash: "rgb(215 229 106 / 30%)", rgb: [215, 229, 106], swatch: "#d7e56a" },
  { id: "sand", label: "Amber", wash: "rgb(214 186 122 / 32%)", rgb: [214, 186, 122], swatch: "#d6ba7a" },
  { id: "clay", label: "Coral", wash: "rgb(224 138 114 / 25%)", rgb: [224, 138, 114], swatch: "#e08a72" },
  { id: "bloom", label: "Rose", wash: "rgb(206 150 176 / 30%)", rgb: [206, 150, 176], swatch: "#ce96b0" },
  { id: "dusk", label: "Blue", wash: "rgb(138 164 204 / 32%)", rgb: [138, 164, 204], swatch: "#8aa4cc" },
  { id: "tide", label: "Teal", wash: "rgb(126 186 178 / 30%)", rgb: [126, 186, 178], swatch: "#7ebab2" },
  { id: "ink", label: "Slate", wash: "rgb(88 92 102 / 55%)", rgb: [88, 92, 102], swatch: "#585c66" },
];

export const ACCENT_PRESETS: Array<{ id: AccentColorId; label: string; color: string; ink: string }> = [
  { id: "lime", label: "Lime", color: "#d7e56a", ink: "#1a2208" },
  { id: "sky", label: "Sky", color: "#7cc4fa", ink: "#081b2e" },
  { id: "amber", label: "Amber", color: "#f6c177", ink: "#281805" },
  { id: "rose", label: "Rose", color: "#f099b6", ink: "#2a0c18" },
  { id: "violet", label: "Violet", color: "#c4a7f5", ink: "#1b1033" },
  { id: "emerald", label: "Emerald", color: "#7ad6b0", ink: "#062118" },
  { id: "mono", label: "Mono", color: "#f3ecdf", ink: "#141612" },
];

export const APPEARANCE_THEMES: Array<{
  id: string;
  label: string;
  description: string;
  patch: Partial<Appearance>;
}> = [
  {
    id: "obsidian",
    label: "Obsidian Glass",
    description: "Balanced frosted dark glass",
    patch: {
      opacity: 64,
      blur: "frosted",
      blurPx: 16,
      radius: "rounded",
      radiusPx: 10,
      headerStyle: "subtle",
      borderStyle: "hairline",
      shadow: "soft",
      tintStrength: 22,
      chameleon: false,
      labelShadow: true,
    },
  },
  {
    id: "crystal",
    label: "Crystal Clear",
    description: "0% opacity, 0px blur",
    patch: {
      opacity: 0,
      blur: "none",
      blurPx: 0,
      radius: "soft",
      radiusPx: 16,
      headerStyle: "minimal",
      borderStyle: "none",
      shadow: "none",
      tintStrength: 0,
      chameleon: false,
      labelShadow: true,
    },
  },
  {
    id: "frosted",
    label: "Frosted Slate",
    description: "Heavy blur, crisp glass",
    patch: {
      opacity: 48,
      blur: "heavy",
      blurPx: 32,
      radius: "soft",
      radiusPx: 16,
      headerStyle: "filled",
      borderStyle: "crisp",
      shadow: "soft",
      tintStrength: 26,
      chameleon: false,
      labelShadow: true,
    },
  },
  {
    id: "contrast",
    label: "High Contrast",
    description: "Solid readability, accent border",
    patch: {
      opacity: 88,
      blur: "subtle",
      blurPx: 6,
      radius: "sharp",
      radiusPx: 4,
      headerStyle: "filled",
      borderStyle: "accent",
      shadow: "deep",
      tintStrength: 18,
      chameleon: false,
      labelShadow: true,
    },
  },
  {
    id: "zen",
    label: "Midnight Zen",
    description: "Fades softly until hovered",
    patch: {
      opacity: 54,
      blur: "frosted",
      blurPx: 16,
      radius: "rounded",
      radiusPx: 10,
      headerStyle: "minimal",
      borderStyle: "hairline",
      shadow: "none",
      tintStrength: 16,
      chameleon: true,
      chameleonIdle: 48,
      labelShadow: true,
    },
  },
];

export function isTint(value: unknown): value is Tint {
  return TINTS.some((tint) => tint.id === value);
}

export function tintOf(value: unknown) {
  return TINTS.find((tint) => tint.id === value) ?? TINTS[0];
}

export function accentOf(value: unknown) {
  return ACCENT_PRESETS.find((item) => item.id === value) ?? ACCENT_PRESETS[0];
}

export function applyAccentCss(accentId: unknown) {
  if (typeof document === "undefined") return;
  const accent = accentOf(accentId);
  document.documentElement.style.setProperty("--color-accent", accent.color);
  document.documentElement.style.setProperty("--color-accent-ink", accent.ink);
}

export function parseHexRgb(hex: string | undefined): [number, number, number] | null {
  if (!hex) return null;
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function blurPresetToPx(blur: Appearance["blur"]): number {
  if (blur === "none") return 0;
  if (blur === "subtle") return 6;
  if (blur === "heavy") return 32;
  return 16;
}

export function pxToBlurPreset(px: number): Appearance["blur"] {
  const n = Math.round(Number(px) || 0);
  if (n <= 0) return "none";
  if (n <= 10) return "subtle";
  if (n <= 22) return "frosted";
  return "heavy";
}

export function radiusPresetToPx(radius: Appearance["radius"]): number {
  if (radius === "sharp") return 4;
  if (radius === "soft") return 16;
  if (radius === "pill") return 24;
  return 10;
}

export function pxToRadiusPreset(px: number): Appearance["radius"] {
  const n = Math.round(Number(px) || 0);
  if (n <= 6) return "sharp";
  if (n <= 13) return "rounded";
  if (n <= 20) return "soft";
  return "pill";
}

export function buildBackdropFilter(blurPx: number): string {
  const px = Math.min(40, Math.max(0, Math.round(Number(blurPx) || 0)));
  return px > 0 ? `blur(${px}px) saturate(135%)` : "none";
}

/**
 * Blends a subtle tint wash over a dark neutral glass base so white icon labels
 * remain crisp and legible even at 85–100% panel opacity. Returns "transparent" at 0%.
 */
export function buildPanelBackground(
  tintId: Tint,
  opacity: number,
  tintStrength: number,
  customHex?: string,
): string {
  const op = Math.min(100, Math.max(0, Math.round(Number(opacity) || 0)));
  if (op === 0) return "transparent";
  const baseAlpha = op / 100;
  const customRgb = parseHexRgb(customHex);
  const strength = Math.min(80, Math.max(0, Number(tintStrength) || 0)) / 100;
  if (strength === 0) {
    return `rgb(16 18 14 / ${op}%)`;
  }
  if (!customRgb && tintId === "none") {
    const top = Number((baseAlpha * strength * 0.45).toFixed(3));
    const bot = Number((baseAlpha * strength * 0.2).toFixed(3));
    return `linear-gradient(160deg, rgba(96, 114, 88, ${top}), rgba(96, 114, 88, ${bot})), rgb(16 18 14 / ${op}%)`;
  }
  const [r, g, b] = customRgb ?? tintOf(tintId).rgb;
  const tintAlphaTop = Number((baseAlpha * Math.min(0.72, strength * 0.9)).toFixed(3));
  const tintAlphaBot = Number((baseAlpha * Math.min(0.36, strength * 0.42)).toFixed(3));
  return `linear-gradient(160deg, rgba(${r}, ${g}, ${b}, ${tintAlphaTop}), rgba(${r}, ${g}, ${b}, ${tintAlphaBot})), rgb(16 18 14 / ${op}%)`;
}
