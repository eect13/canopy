import { useEffect, useState } from "react";
import { Copy, ExternalLink, FolderOpen, Pencil, X } from "lucide-react";
import { formatBytes, formatDay } from "@/lib/canopy/format";
import { useCanopy } from "@/lib/canopy/store";
import { nodeById, pathOf } from "@/lib/canopy/vfs";
import { openPath, revealInExplorer, runningInWindowsApp } from "@/lib/canopy/windows";
import { IconButton } from "./ui";

export function Inspector() {
  const selectedId = useCanopy((state) => state.selectedId);
  const selectedDisk = useCanopy((state) => state.selectedDisk);
  const nodes = useCanopy((state) => state.nodes);
  const node = selectedId ? nodeById(nodes, selectedId) : undefined;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const isWindows = runningInWindowsApp();

  const activeName = node?.kind === "file" ? node.name : selectedDisk?.name ?? "";
  useEffect(() => {
    setEditing(false);
    setDraft(activeName);
  }, [selectedId, selectedDisk?.path, activeName]);

  if ((!node || node.kind !== "file") && !selectedDisk) return null;

  const isDisk = !!selectedDisk && (!node || node.kind !== "file");
  const title = isDisk ? selectedDisk!.name : node!.name;
  const path = isDisk ? selectedDisk!.path : pathOf(nodes, node!.id);
  const size = isDisk ? selectedDisk!.size : node!.size;
  const mtime = isDisk ? selectedDisk!.mtime : node!.mtime;

  function close() {
    useCanopy.getState().select(null);
    useCanopy.getState().selectDisk(null);
  }

  function copyPath() {
    void navigator.clipboard?.writeText(path).then(
      () => useCanopy.setState({ status: "Path copied." }),
      () => useCanopy.setState({ status: "Could not copy path." }),
    );
  }

  function commitRename() {
    const next = draft.trim();
    if (!next || next === title) {
      setEditing(false);
      return;
    }
    if (isDisk && selectedDisk) {
      void useCanopy.getState().renameDiskItem(selectedDisk.path, next);
    } else if (node) {
      useCanopy.getState().renameVirtualNode(node.id, next);
    }
    setEditing(false);
  }

  return (
    <aside
      aria-label="File details"
      className="pointer-events-auto fixed bottom-11 left-1/2 z-40 w-[min(28rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-lg border border-line bg-bg/95 p-3 shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-start gap-2">
        {editing ? (
          <form
            className="flex min-w-0 flex-1 items-center gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              commitRename();
            }}
          >
            <input
              aria-label="New file name"
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              className="h-8 min-w-0 flex-1 rounded-md border border-accent bg-surface px-2 text-sm outline-none"
            />
            <button type="submit" className="h-8 rounded-md bg-accent px-2.5 text-xs font-medium text-accent-ink">
              Save
            </button>
            <button type="button" className="h-8 rounded-md border border-line px-2 text-xs" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{title}</h2>
            <span className="shrink-0 rounded-full border border-line bg-surface px-1.5 py-0.5 text-[10px] text-muted">
              {isDisk ? "Local" : "Sample"}
            </span>
          </div>
        )}
        <IconButton aria-label="Close file" className="size-7 border-0" onClick={close}>
          <X className="size-4" />
        </IconButton>
      </div>

      <p className="mt-1 truncate text-xs text-muted" title={path}>
        {path}
      </p>
      {(size > 0 || mtime > 0) && (
        <p className="mt-1 text-xs text-fg/85">
          {size > 0 ? formatBytes(size) : ""}
          {size > 0 && mtime > 0 ? " · " : ""}
          {mtime > 0 ? formatDay(mtime) : ""}
        </p>
      )}
      {!isDisk && node?.text ? <p className="mt-2 text-sm text-fg/90">{node.text}</p> : null}

      <div className="mt-3 flex flex-wrap gap-1.5">
        {isDisk && isWindows && (
          <>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3 text-xs font-medium text-accent-ink"
              onClick={() => {
                void openPath(path).catch((err: unknown) => {
                  useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open file." });
                });
              }}
            >
              <ExternalLink className="size-3.5" />
              Open
            </button>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-xs hover:bg-surface-2"
              onClick={() => {
                void revealInExplorer(path).catch((err: unknown) => {
                  useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open File Explorer." });
                });
              }}
            >
              <FolderOpen className="size-3.5" />
              Explorer
            </button>
          </>
        )}
        <button
          type="button"
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-xs hover:bg-surface-2"
          onClick={() => {
            if (isDisk && selectedDisk) useCanopy.getState().pinDiskItem({ path: selectedDisk.path, name: selectedDisk.name, kind: selectedDisk.kind });
            else if (node) useCanopy.getState().pinNode(node.id);
          }}
        >
          Pin to board
        </button>
        <button
          type="button"
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-xs hover:bg-surface-2"
          onClick={() => {
            setDraft(title);
            setEditing(true);
          }}
        >
          <Pencil className="size-3" />
          Rename
        </button>
        <button
          type="button"
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-xs hover:bg-surface-2"
          onClick={copyPath}
        >
          <Copy className="size-3" />
          Copy path
        </button>
      </div>
    </aside>
  );
}
