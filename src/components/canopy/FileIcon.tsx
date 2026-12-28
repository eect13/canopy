import { FileArchive, FileText, Film, Folder, Image, Music, Package } from "lucide-react";
import { useWindowsIcon } from "@/lib/canopy/iconCache";
import { useCanopy } from "@/lib/canopy/store";
import { extOf } from "@/lib/canopy/vfs";
import { WindowsFileFallback, WindowsFolderFallback } from "./WindowsIcons";

export function FileIcon({
  kind,
  name,
  box,
  diskPath,
}: {
  kind: "dir" | "file";
  name: string;
  box: string;
  diskPath?: string;
}) {
  const iconTheme = useCanopy((state) => state.appearance.iconTheme);
  const realIcon = useWindowsIcon(iconTheme === "windows" ? diskPath : undefined);
  if (iconTheme === "windows") {
    if (realIcon) {
      return <img src={realIcon} alt="" draggable={false} className={box + " shrink-0 object-contain select-none"} />;
    }
    return kind === "dir" ? <WindowsFolderFallback className={box} /> : <WindowsFileFallback className={box} />;
  }
  if (kind === "dir") return <Folder className={box + " text-accent"} />;
  const ext = extOf(name);
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "tif", "tiff", "heic", "avif"].includes(ext)) return <Image className={box} />;
  if (["mp4", "mov", "mkv", "webm", "avi", "wmv", "m4v"].includes(ext)) return <Film className={box} />;
  if (["mp3", "flac", "wav", "aac", "m4a", "ogg"].includes(ext)) return <Music className={box} />;
  if (["zip", "rar", "7z", "tar", "gz", "bz2"].includes(ext)) return <FileArchive className={box} />;
  if (["exe", "msi", "msix", "dmg", "pkg", "deb", "rpm"].includes(ext)) return <Package className={box} />;
  return <FileText className={box} />;
}
