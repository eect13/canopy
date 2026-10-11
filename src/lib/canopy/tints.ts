import type { Tint } from "./types.ts";

export const TINTS: Array<{ id: Tint; label: string; wash: string; swatch: string }> = [
  { id: "none", label: "Clear", wash: "rgb(18 20 14 / 45%)", swatch: "#3a4032" },
  { id: "sage", label: "Sage", wash: "rgb(215 229 106 / 30%)", swatch: "#d7e56a" },
  { id: "sand", label: "Sand", wash: "rgb(214 186 122 / 32%)", swatch: "#d6ba7a" },
  { id: "clay", label: "Clay", wash: "rgb(224 138 114 / 25%)", swatch: "#e08a72" },
  { id: "bloom", label: "Bloom", wash: "rgb(206 150 176 / 30%)", swatch: "#ce96b0" },
  { id: "dusk", label: "Dusk", wash: "rgb(138 164 204 / 32%)", swatch: "#8aa4cc" },
  { id: "tide", label: "Tide", wash: "rgb(126 186 178 / 30%)", swatch: "#7ebab2" },
  { id: "ink", label: "Ink", wash: "rgb(88 92 102 / 55%)", swatch: "#585c66" },
];

export function isTint(value: unknown): value is Tint {
  return TINTS.some((tint) => tint.id === value);
}

export function tintOf(value: unknown) {
  return TINTS.find((tint) => tint.id === value) ?? TINTS[0];
}
