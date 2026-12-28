import type { DesktopEntry, EntryStat, InstalledApp, MonitorInfo, WindowsFolders, WindowsWallpaperInfo } from "./types.ts";

type TauriInternals = {
  invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
};

export type DiskEntry = {
  name: string;
  kind: "dir" | "file";
  size: number;
  mtime: number;
};

function tauriInvoke(): TauriInternals["invoke"] | null {
  if (typeof window === "undefined") return null;
  const internals = (window as Window & { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  return internals?.invoke ?? null;
}

export function runningInWindowsApp(): boolean {
  return tauriInvoke() !== null;
}

export async function registerAutoStart(enable: boolean, preferAdmin?: boolean): Promise<string> {
  const invoke = tauriInvoke();
  if (!invoke) {
    return enable
      ? "Saved for the Windows app. Installing Canopy writes the startup entry, and the next Windows launch keeps it."
      : "Saved. Canopy will not start with Windows.";
  }
  await invoke("set_auto_start", { enable, preferAdmin: preferAdmin ?? null });
  return enable
    ? preferAdmin
      ? "Canopy will start elevated with Windows (Task Scheduler)."
      : "Canopy will start with Windows."
    : "Canopy will not start with Windows.";
}

export async function setAdminStartupMode(enable: boolean, autoStart: boolean): Promise<string> {
  const invoke = tauriInvoke();
  if (!invoke) {
    return enable
      ? "Saved: Administrator mode will apply in the Windows app."
      : "Saved: Normal user mode will apply in the Windows app.";
  }
  const value = await invoke("set_admin_startup_mode", { enable, autoStart });
  return typeof value === "string" && value ? value : "Startup mode updated.";
}

export async function relaunchAsAdmin(elevated: boolean): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Relaunch works when Canopy runs on Windows.");
  await invoke("relaunch_as_admin", { elevated });
}

export async function syncStartup(saved: boolean): Promise<{ enabled: boolean }> {
  const invoke = tauriInvoke();
  if (!invoke) return { enabled: saved };
  const registered = (await invoke("auto_start_enabled")) === true;
  if (saved && !registered) {
    await invoke("set_auto_start", { enable: true, preferAdmin: null });
    return { enabled: true };
  }
  if (registered && !saved) return { enabled: true };
  return { enabled: registered };
}

export async function setMinimizeToTray(enable: boolean): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) return;
  try {
    await invoke("set_minimize_to_tray", { enable });
  } catch {
    // Ignore on non-desktop runtimes.
  }
}

export async function getWindowsFolders(): Promise<WindowsFolders | null> {
  const invoke = tauriInvoke();
  if (!invoke) return null;
  const value = await invoke("get_windows_folders");
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<WindowsFolders>;
  return {
    desktop: typeof row.desktop === "string" ? row.desktop : "",
    downloads: typeof row.downloads === "string" ? row.downloads : "",
    documents: typeof row.documents === "string" ? row.documents : "",
  };
}

export async function listMonitors(): Promise<MonitorInfo[]> {
  const invoke = tauriInvoke();
  if (!invoke) return [];
  const value = await invoke("list_monitors");
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, idx) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<MonitorInfo>;
    const width = Number(row.width) || 0;
    const height = Number(row.height) || 0;
    if (!width || !height) return [];
    return [
      {
        name: typeof row.name === "string" && row.name.trim() ? row.name : `Display ${idx + 1}`,
        width,
        height,
        x: Number.isFinite(Number(row.x)) ? Math.round(Number(row.x)) : 0,
        y: Number.isFinite(Number(row.y)) ? Math.round(Number(row.y)) : 0,
        primary: typeof row.primary === "boolean" ? row.primary : idx === 0,
        scale: Number.isFinite(Number(row.scale)) && Number(row.scale) > 0 ? Number(row.scale) : 1,
      },
    ];
  });
}

export async function setPeekHotkey(hotkey: string): Promise<string> {
  const invoke = tauriInvoke();
  if (!invoke) {
    return hotkey === "Off"
      ? "Global Peek hotkey disabled."
      : `Saved ${hotkey} (active inside Canopy preview and system-wide in the Windows app).`;
  }
  const value = await invoke("set_peek_hotkey", { hotkey });
  return typeof value === "string" && value ? value : `Peek hotkey set to ${hotkey}.`;
}

export async function pickFolder(): Promise<string | null> {
  const invoke = tauriInvoke();
  if (!invoke) return null;
  const value = await invoke("pick_folder");
  return typeof value === "string" && value ? value : null;
}

export type ScanFile = { name: string; rel: string; size: number; mtime: number };
export type TransferRequest = { from: string; to: string; mode: "move" | "copy" };
export type TransferResult = { from: string; to: string; ok: boolean; error: string };

function asTransfer(value: unknown): TransferResult[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<TransferResult>;
    if (typeof row.from !== "string" || typeof row.to !== "string") return [];
    return [{ from: row.from, to: row.to, ok: row.ok === true, error: typeof row.error === "string" ? row.error : "" }];
  });
}

export async function scanFolder(path: string, recursive: boolean): Promise<ScanFile[]> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("This folder is organized when Canopy runs on Windows.");
  const value = await invoke("scan_folder", { path, recursive });
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<ScanFile>;
    if (typeof row.name !== "string" || typeof row.rel !== "string") return [];
    return [{ name: row.name, rel: row.rel, size: Number(row.size) || 0, mtime: Number(row.mtime) || 0 }];
  });
}

export async function hashFiles(paths: string[]): Promise<Array<{ path: string; hash: string; size: number; error: string }>> {
  const invoke = tauriInvoke();
  if (!invoke) return [];
  const value = await invoke("hash_files", { paths });
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as { path?: unknown; hash?: unknown; size?: unknown; error?: unknown };
    if (typeof row.path !== "string") return [];
    return [
      {
        path: row.path,
        hash: typeof row.hash === "string" ? row.hash : "",
        size: Number(row.size) || 0,
        error: typeof row.error === "string" ? row.error : "",
      },
    ];
  });
}

export async function transferFiles(ops: TransferRequest[]): Promise<TransferResult[]> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("This folder is organized when Canopy runs on Windows.");
  return asTransfer(await invoke("transfer_files", { ops }));
}

export async function undoTransfers(ops: TransferRequest[]): Promise<TransferResult[]> {
  const invoke = tauriInvoke();
  if (!invoke) return [];
  return asTransfer(await invoke("undo_transfers", { ops }));
}

export async function createDiskFolder(parent: string, name: string): Promise<string> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Creating disk folders works when Canopy runs on Windows.");
  const value = await invoke("create_folder", { parent, name });
  return typeof value === "string" ? value : "";
}

export async function renameDiskEntry(path: string, newName: string): Promise<string> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Renaming disk files works when Canopy runs on Windows.");
  const value = await invoke("rename_entry", { path, newName });
  return typeof value === "string" ? value : path;
}

export async function watchFolders(paths: string[]): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) return;
  try {
    await invoke("watch_folders", { paths });
  } catch {
    // A missing watcher still leaves Preview and the 30 second check.
  }
}

export async function diskDirty(): Promise<boolean> {
  const invoke = tauriInvoke();
  if (!invoke) return false;
  return (await invoke("disk_dirty")) === true;
}

export async function readFolder(path: string): Promise<DiskEntry[]> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("This path opens in the Windows app.");
  const value = await invoke("read_folder", { path });
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<DiskEntry>;
    if (typeof row.name !== "string" || (row.kind !== "dir" && row.kind !== "file")) return [];
    return [{ name: row.name, kind: row.kind, size: Number(row.size) || 0, mtime: Number(row.mtime) || 0 }];
  });
}

export async function openPath(path: string): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Opening files works when Canopy runs on Windows.");
  await invoke("open_path", { path });
}

export async function revealInExplorer(path: string): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("File Explorer opens when Canopy runs on Windows.");
  await invoke("reveal_in_explorer", { path });
}

export async function showFileProperties(path: string): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Properties dialog opens when Canopy runs on Windows.");
  await invoke("show_file_properties", { path });
}

export async function runAsAdmin(target: string): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Run as Administrator works when Canopy runs on Windows.");
  await invoke("run_as_admin", { target });
}

export async function isRunningElevated(): Promise<boolean> {
  const invoke = tauriInvoke();
  if (!invoke) return false;
  try {
    return (await invoke("is_elevated")) === true;
  } catch {
    return false;
  }
}

export type DesktopBoardSpec = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

export async function syncDesktopBoards(boards: DesktopBoardSpec[], peek: boolean): Promise<number> {
  const invoke = tauriInvoke();
  if (!invoke) return 0;
  try {
    const count = await invoke("sync_desktop_boards", { boards, peek });
    return typeof count === "number" ? count : boards.length;
  } catch {
    return 0;
  }
}

export async function createDiskFile(parent: string, name: string): Promise<string> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Creating files works when Canopy runs on Windows.");
  const value = await invoke("create_file", { parent, name });
  return typeof value === "string" ? value : "";
}

export async function recycleDiskEntries(paths: string[]): Promise<number> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Recycle Bin works when Canopy runs on Windows.");
  const value = await invoke("recycle_entries", { paths });
  return typeof value === "number" ? value : paths.length;
}

export type RecycleBinInfo = {
  items: number;
  bytes: number;
  icon: string | null;
};

export async function getRecycleBinInfo(): Promise<RecycleBinInfo> {
  const invoke = tauriInvoke();
  if (!invoke) return { items: 0, bytes: 0, icon: null };
  try {
    const value = await invoke("get_recycle_bin_info");
    if (!value || typeof value !== "object") return { items: 0, bytes: 0, icon: null };
    const row = value as Partial<RecycleBinInfo>;
    return {
      items: typeof row.items === "number" && Number.isFinite(row.items) ? row.items : 0,
      bytes: typeof row.bytes === "number" && Number.isFinite(row.bytes) ? row.bytes : 0,
      icon: typeof row.icon === "string" && row.icon.startsWith("data:image/") ? row.icon : null,
    };
  } catch {
    return { items: 0, bytes: 0, icon: null };
  }
}

export async function openRecycleBin(): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Recycle Bin opens when Canopy runs on Windows.");
  await invoke("open_recycle_bin");
}

export async function emptyRecycleBin(): Promise<boolean> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Recycle Bin works when Canopy runs on Windows.");
  return (await invoke("empty_recycle_bin")) === true;
}

export async function pasteDiskEntries(sources: string[], destDir: string, mode: "cut" | "copy"): Promise<number> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Moving or copying files works when Canopy runs on Windows.");
  const value = await invoke("paste_disk_entries", { sources, destDir, mode });
  return typeof value === "number" ? value : 0;
}

export async function openWindowsShellAction(
  action: "display" | "personalize" | "terminal" | "desktop-explorer",
): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) return;
  try {
    await invoke("open_windows_shell_action", { action });
  } catch {
    // Ignore outside Windows.
  }
}

export async function closeDesktopPanels(): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) return;
  try {
    await invoke("close_desktop_panels");
  } catch {
    // Ignore on non-desktop runtimes.
  }
}

export async function broadcastStateSync(): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) return;
  try {
    await invoke("broadcast_state_sync");
  } catch {
    // Ignore when no overlay windows exist.
  }
}

export async function launchApp(target: string): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) {
    const trimmed = target.trim();
    if (/^https?:\/\//i.test(trimmed) && typeof window !== "undefined") {
      window.open(trimmed, "_blank", "noopener,noreferrer");
      return;
    }
    throw new Error("Launching local Windows apps runs inside the native Windows app.");
  }
  await invoke("launch_app", { target });
}

export async function pickAppFile(): Promise<InstalledApp | null> {
  const invoke = tauriInvoke();
  if (!invoke) return null;
  const value = await invoke("pick_app_file");
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<InstalledApp>;
  if (typeof row.name !== "string" || typeof row.target !== "string") return null;
  return { name: row.name, target: row.target, category: typeof row.category === "string" ? row.category : "Custom" };
}

export async function pickAppFiles(): Promise<InstalledApp[]> {
  const invoke = tauriInvoke();
  if (!invoke) return [];
  const value = await invoke("pick_app_files");
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<InstalledApp>;
    if (typeof row.name !== "string" || typeof row.target !== "string") return [];
    return [{ name: row.name, target: row.target, category: typeof row.category === "string" ? row.category : "Custom" }];
  });
}

export async function listInstalledApps(): Promise<InstalledApp[]> {
  const invoke = tauriInvoke();
  if (!invoke) return [];
  const value = await invoke("list_installed_apps");
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<InstalledApp>;
    if (typeof row.name !== "string" || typeof row.target !== "string") return [];
    return [{ name: row.name, target: row.target, category: typeof row.category === "string" ? row.category : "Apps" }];
  });
}

export async function listDesktopEntries(): Promise<DesktopEntry[]> {
  const invoke = tauriInvoke();
  if (!invoke) return [];
  const value = await invoke("list_desktop_entries");
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<DesktopEntry>;
    if (typeof row.name !== "string" || typeof row.path !== "string") return [];
    const kind = row.kind === "shortcut" || row.kind === "dir" ? row.kind : "file";
    return [{ name: row.name, path: row.path, kind, isPublic: row.isPublic === true }];
  });
}

export async function getFileIcons(paths: string[]): Promise<Record<string, string>> {
  const invoke = tauriInvoke();
  if (!invoke || paths.length === 0) return {};
  try {
    const value = await invoke("get_file_icons", { paths });
    if (!value || typeof value !== "object") return {};
    const out: Record<string, string> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (typeof val === "string" && val.startsWith("data:image/")) {
        out[key] = val;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function setWindowsDesktopIconsHidden(hidden: boolean): Promise<boolean> {
  const invoke = tauriInvoke();
  if (!invoke) return false;
  try {
    return (await invoke("set_windows_desktop_icons_hidden", { hidden })) === true;
  } catch {
    return false;
  }
}

export async function openMainWindow(): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) return;
  try {
    await invoke("open_main_window");
  } catch {
    // Ignore in web preview.
  }
}

export async function quitApp(): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) return;
  try {
    await invoke("quit_app");
  } catch {
    // Ignore in web preview.
  }
}

export async function hideMainWindow(): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) return;
  try {
    await invoke("hide_main_window");
  } catch {
    // Ignore in web preview.
  }
}

export type ShellMenuExtraItem = {
  id: string;
  label: string;
  separatorAfter?: boolean;
  checked?: boolean;
  children?: ShellMenuExtraItem[];
};

export type ShellMenuRequest = {
  kind: "item" | "folderBg" | "desktopBg";
  path?: string;
  canopyItems?: ShellMenuExtraItem[];
  placement?: "top" | "bottom" | "submenu";
};

export type ShellMenuResult = {
  outcome: "dismissed" | "shell" | "rename" | "canopy";
  canopyId?: string | null;
  verb?: string | null;
};

export async function showShellContextMenu(req: ShellMenuRequest): Promise<ShellMenuResult | null> {
  const invoke = tauriInvoke();
  if (!invoke) return null;
  const value = await invoke("show_shell_context_menu", {
    req: {
      kind: req.kind,
      path: req.path ?? null,
      canopyItems: req.canopyItems ?? [],
      placement: req.placement ?? null,
    },
  });
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<ShellMenuResult>;
  const outcome =
    row.outcome === "shell" || row.outcome === "rename" || row.outcome === "canopy" ? row.outcome : "dismissed";
  return {
    outcome,
    canopyId: typeof row.canopyId === "string" ? row.canopyId : null,
    verb: typeof row.verb === "string" ? row.verb : null,
  };
}

let wallpaperPromise: Promise<WindowsWallpaperInfo | null> | null = null;

export function clearWindowsWallpaperCache() {
  wallpaperPromise = null;
}

export function getWindowsWallpaper(force = false): Promise<WindowsWallpaperInfo | null> {
  if (force || !wallpaperPromise) {
    const invoke = tauriInvoke();
    if (!invoke) return Promise.resolve(null);
    wallpaperPromise = invoke("get_windows_wallpaper")
      .then((value) => {
        if (!value || typeof value !== "object") return null;
        const row = value as Partial<WindowsWallpaperInfo>;
        const fit =
          row.fit === "fit" ||
          row.fit === "stretch" ||
          row.fit === "tile" ||
          row.fit === "center" ||
          row.fit === "span"
            ? row.fit
            : "fill";
        return {
          dataUrl: typeof row.dataUrl === "string" && row.dataUrl.startsWith("data:image/") ? row.dataUrl : null,
          backgroundColor: typeof row.backgroundColor === "string" && /^#[0-9a-fA-F]{6}$/.test(row.backgroundColor) ? row.backgroundColor : "#10120e",
          fit,
          screenWidth: typeof row.screenWidth === "number" && row.screenWidth > 0 ? row.screenWidth : 1920,
          screenHeight: typeof row.screenHeight === "number" && row.screenHeight > 0 ? row.screenHeight : 1080,
          workOffsetX: typeof row.workOffsetX === "number" && Number.isFinite(row.workOffsetX) ? row.workOffsetX : 0,
          workOffsetY: typeof row.workOffsetY === "number" && Number.isFinite(row.workOffsetY) ? row.workOffsetY : 0,
        } satisfies WindowsWallpaperInfo;
      })
      .catch(() => {
        wallpaperPromise = null;
        return null;
      });
  }
  return wallpaperPromise;
}

export async function statEntries(paths: string[]): Promise<Record<string, EntryStat>> {
  const invoke = tauriInvoke();
  if (!invoke || paths.length === 0) return {};
  const value = await invoke("stat_entries", { paths });
  if (!value || typeof value !== "object") return {};
  const out: Record<string, EntryStat> = {};
  for (const [k, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Partial<EntryStat>;
    out[k] = {
      size: typeof row.size === "number" && Number.isFinite(row.size) ? row.size : 0,
      mtime: typeof row.mtime === "number" && Number.isFinite(row.mtime) ? row.mtime : 0,
      kind: row.kind === "dir" ? "dir" : "file",
    };
  }
  return out;
}

export async function loadWorkspaceFile(): Promise<string | null> {
  const invoke = tauriInvoke();
  if (!invoke) return null;
  try {
    const value = await invoke("load_workspace_file");
    return typeof value === "string" && value.trim().length > 0 ? value : null;
  } catch {
    return null;
  }
}

export async function saveWorkspaceFile(data: string): Promise<{ ok: boolean; error?: string }> {
  const invoke = tauriInvoke();
  if (!invoke) return { ok: false, error: "Not running inside Windows app." };
  try {
    await invoke("save_workspace_file", { data });
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : typeof err === "string" ? err : "Unknown error";
    return { ok: false, error: message };
  }
}

export async function listenTauriEvent<T>(eventName: string, handler: (payload: T) => void): Promise<() => void> {
  if (!runningInWindowsApp()) return () => {};
  try {
    const mod = await import("@tauri-apps/api/event");
    return await mod.listen<T>(eventName, (event) => handler(event.payload));
  } catch {
    return () => {};
  }
}
