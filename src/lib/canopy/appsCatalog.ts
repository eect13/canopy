import type { AppColor, AppGlyph, AppShortcut } from "./types.ts";

export const APP_COLORS: Record<AppColor, { bg: string; fg: string; label: string }> = {
  lime: { bg: "linear-gradient(145deg, #d7e56a, #9bb13a)", fg: "#1a2208", label: "Lime" },
  sky: { bg: "linear-gradient(145deg, #56b4ff, #2563eb)", fg: "#f5faff", label: "Sky" },
  violet: { bg: "linear-gradient(145deg, #a78bfa, #6d28d9)", fg: "#faf5ff", label: "Violet" },
  amber: { bg: "linear-gradient(145deg, #fbbf24, #d97706)", fg: "#2a1802", label: "Amber" },
  coral: { bg: "linear-gradient(145deg, #fb923c, #ea580c)", fg: "#fff7ed", label: "Coral" },
  emerald: { bg: "linear-gradient(145deg, #34d399, #059669)", fg: "#052e16", label: "Emerald" },
  rose: { bg: "linear-gradient(145deg, #fb7185, #e11d48)", fg: "#fff1f2", label: "Rose" },
  slate: { bg: "linear-gradient(145deg, #64748b, #334155)", fg: "#f8fafc", label: "Slate" },
};

export const APP_COLOR_KEYS: AppColor[] = ["lime", "sky", "violet", "amber", "coral", "emerald", "rose", "slate"];

export const APP_GLYPHS: Array<{ id: AppGlyph; label: string }> = [
  { id: "globe", label: "Web" },
  { id: "code", label: "Code" },
  { id: "terminal", label: "Terminal" },
  { id: "folder", label: "Files" },
  { id: "mail", label: "Mail" },
  { id: "message", label: "Chat" },
  { id: "music", label: "Music" },
  { id: "gamepad", label: "Games" },
  { id: "image", label: "Photos" },
  { id: "video", label: "Video" },
  { id: "file", label: "Docs" },
  { id: "calculator", label: "Calc" },
  { id: "settings", label: "Settings" },
  { id: "calendar", label: "Calendar" },
  { id: "sparkles", label: "Design" },
  { id: "compass", label: "Explore" },
];

export const APP_PRESETS: Array<Omit<AppShortcut, "id"> & { category: "System" | "Utilities" }> = [
  { name: "File Explorer", target: "explorer.exe", glyph: "folder", color: "amber", category: "System" },
  { name: "Terminal", target: "wt.exe", glyph: "terminal", color: "slate", category: "System" },
  { name: "Settings", target: "ms-settings:", glyph: "settings", color: "slate", category: "System" },
  { name: "Task Manager", target: "taskmgr.exe", glyph: "settings", color: "coral", category: "System" },
  { name: "Control Panel", target: "control.exe", glyph: "settings", color: "sky", category: "System" },
  { name: "Recycle Bin", target: "shell:RecycleBinFolder", glyph: "folder", color: "slate", category: "System" },
  { name: "Notepad", target: "notepad.exe", glyph: "file", color: "slate", category: "Utilities" },
  { name: "Calculator", target: "calc.exe", glyph: "calculator", color: "emerald", category: "Utilities" },
  { name: "Snipping Tool", target: "snippingtool.exe", glyph: "image", color: "violet", category: "Utilities" },
  { name: "Paint", target: "mspaint.exe", glyph: "sparkles", color: "coral", category: "Utilities" },
];

export function guessAppStyle(name: string, target = ""): { glyph: AppGlyph; color: AppColor } {
  const hay = `${name} ${target}`.toLowerCase();
  if (/chrome|edge|firefox|brave|opera|browser|safari|http/.test(hay)) return { glyph: "globe", color: "sky" };
  if (/code|studio|intellij|cursor|git|dev|python|node/.test(hay)) return { glyph: "code", color: "sky" };
  if (/terminal|powershell|cmd|bash|shell|wt\.exe/.test(hay)) return { glyph: "terminal", color: "slate" };
  if (/explorer|folder|files|finder/.test(hay)) return { glyph: "folder", color: "amber" };
  if (/mail|outlook|thunderbird|gmail/.test(hay)) return { glyph: "mail", color: "sky" };
  if (/discord|slack|teams|chat|telegram|whatsapp/.test(hay)) return { glyph: "message", color: "violet" };
  if (/spotify|music|audio|vlc|itunes|winamp/.test(hay)) return { glyph: "music", color: "emerald" };
  if (/steam|epic|game|xbox|roblox|minecraft|unity/.test(hay)) return { glyph: "gamepad", color: "rose" };
  if (/photo|image|gimp|photoshop|lightroom|figma|canva/.test(hay)) return { glyph: "image", color: "coral" };
  if (/video|obs|premiere|youtube|netflix|twitch|movie/.test(hay)) return { glyph: "video", color: "rose" };
  if (/calc/.test(hay)) return { glyph: "calculator", color: "emerald" };
  if (/setting|control panel/.test(hay)) return { glyph: "settings", color: "slate" };
  if (/calendar|notion|todo|task/.test(hay)) return { glyph: "calendar", color: "amber" };
  return { glyph: "sparkles", color: "lime" };
}
