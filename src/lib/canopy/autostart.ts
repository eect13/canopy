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

export async function registerAutoStart(enable: boolean): Promise<string> {
  const invoke = tauriInvoke();
  if (!invoke) {
    return enable
      ? "Saved for the Windows app. Installing Canopy writes the startup entry, and the next Windows launch keeps it."
      : "Saved. Canopy will not start with Windows.";
  }
  await invoke("set_auto_start", { enable });
  return enable ? "Canopy will start with Windows." : "Canopy will not start with Windows.";
}

export async function syncStartup(saved: boolean): Promise<{ enabled: boolean }> {
  const invoke = tauriInvoke();
  if (!invoke) return { enabled: saved };
  const registered = (await invoke("auto_start_enabled")) === true;
  if (saved && !registered) {
    await invoke("set_auto_start", { enable: true });
    return { enabled: true };
  }
  if (registered && !saved) return { enabled: true };
  return { enabled: registered };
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
    return [{ path: row.path, hash: typeof row.hash === "string" ? row.hash : "", size: Number(row.size) || 0, error: typeof row.error === "string" ? row.error : "" }];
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
