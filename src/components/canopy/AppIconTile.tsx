import {
  Calculator,
  Calendar,
  Code2,
  Compass,
  FileText,
  Folder,
  Gamepad2,
  Globe,
  Image,
  Mail,
  MessageSquare,
  Music,
  Palette,
  Settings,
  Terminal,
  Video,
} from "lucide-react";
import { APP_COLORS } from "@/lib/canopy/appsCatalog";
import { useWindowsIcon } from "@/lib/canopy/iconCache";
import { useCanopy } from "@/lib/canopy/store";
import type { AppColor, AppGlyph } from "@/lib/canopy/types";
import { WindowsAppFallback } from "./WindowsIcons";

export function AppGlyphIcon({ glyph, className }: { glyph: AppGlyph; className: string }) {
  switch (glyph) {
    case "globe":
      return <Globe className={className} />;
    case "code":
      return <Code2 className={className} />;
    case "terminal":
      return <Terminal className={className} />;
    case "folder":
      return <Folder className={className} />;
    case "mail":
      return <Mail className={className} />;
    case "message":
      return <MessageSquare className={className} />;
    case "music":
      return <Music className={className} />;
    case "gamepad":
      return <Gamepad2 className={className} />;
    case "image":
      return <Image className={className} />;
    case "video":
      return <Video className={className} />;
    case "file":
      return <FileText className={className} />;
    case "calculator":
      return <Calculator className={className} />;
    case "settings":
      return <Settings className={className} />;
    case "calendar":
      return <Calendar className={className} />;
    case "compass":
      return <Compass className={className} />;
    default:
      return <Palette className={className} />;
  }
}

export function AppIconTile({
  glyph,
  color,
  target,
  size = "medium",
}: {
  glyph: AppGlyph;
  color: AppColor;
  target?: string;
  size?: "mini" | "small" | "medium" | "large";
}) {
  const iconTheme = useCanopy((state) => state.appearance.iconTheme);
  const realIcon = useWindowsIcon(iconTheme === "windows" ? target : undefined);
  const palette = APP_COLORS[color] ?? APP_COLORS.lime;
  const box =
    size === "mini"
      ? "size-5 rounded-[28%]"
      : size === "small"
        ? "size-9 rounded-[26%]"
        : size === "large"
          ? "size-14 rounded-[24%]"
          : "size-11 rounded-[24%]";
  const imgBox =
    size === "mini" ? "size-5" : size === "small" ? "size-8" : size === "large" ? "size-14" : "size-11";
  const iconCls =
    size === "mini" ? "size-3" : size === "small" ? "size-4.5" : size === "large" ? "size-7" : "size-5.5";

  if (iconTheme === "windows") {
    if (realIcon) {
      return (
        <img
          src={realIcon}
          alt=""
          draggable={false}
          className={`${imgBox} shrink-0 object-contain select-none`}
        />
      );
    }
    return <WindowsAppFallback className={imgBox} />;
  }

  return (
    <span
      className={`grid shrink-0 place-items-center border border-white/20 shadow-md ${box}`}
      style={{ background: palette.bg, color: palette.fg }}
    >
      <AppGlyphIcon glyph={glyph} className={iconCls} />
    </span>
  );
}
