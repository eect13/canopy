import { useRef, useState } from "react";
import { Bookmark, Camera, Check, Download, Pencil, RotateCcw, Save, Trash2, Upload } from "lucide-react";
import { useCanopy } from "@/lib/canopy/store";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";

export function SnapshotsView() {
  const snapshots = useCanopy((state) => state.snapshots);
  const profiles = useCanopy((state) => state.profiles);
  const activeProfileId = useCanopy((state) => state.activeProfileId);
  const [profileLabel, setProfileLabel] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [label, setLabel] = useState("");
  const [profMenu, setProfMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [snapMenu, setSnapMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  function commitRename(id: string) {
    const trimmed = renameDraft.trim();
    setRenamingId(null);
    if (trimmed) useCanopy.getState().renameProfile(id, trimmed);
  }

  function exportLayout() {
    const json = useCanopy.getState().exportSnapshot();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "canopy-layout.json";
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    useCanopy.setState({ status: "Exported layout JSON." });
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-6">
      <header>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-fg">Profiles &amp; Backup</h1>
        <p className="mt-1 text-sm text-muted">
          Save quick-switch profiles, checkpoint snapshots, and JSON backups.
        </p>
      </header>

      <section className="rounded-xl border border-line bg-surface p-5">
        <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Layout Profiles ({profiles.length})</h2>
        <p className="mt-1 text-xs text-muted">
          Switching auto-saves the active profile first.
        </p>
        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            useCanopy.getState().saveProfile(profileLabel);
            setProfileLabel("");
          }}
        >
          <input
            aria-label="Profile name"
            value={profileLabel}
            placeholder="e.g. Work, Gaming, Minimal"
            onChange={(event) => setProfileLabel(event.target.value)}
            className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 text-sm outline-none focus-visible:border-accent"
          />
          <button
            type="submit"
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-medium text-accent-ink"
          >
            <Bookmark className="size-4" />
            Save Profile
          </button>
        </form>

        {profiles.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No profiles saved yet.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {[...profiles].reverse().map((prof) => {
              const isActive = prof.id === activeProfileId;
              const isRenaming = renamingId === prof.id;
              return (
                <li
                  key={prof.id}
                  onContextMenu={(event) => {
                    if ((event.target as HTMLElement).closest("input, textarea")) return;
                    event.preventDefault();
                    event.stopPropagation();
                    setSnapMenu(null);
                    setProfMenu({ x: event.clientX, y: event.clientY, id: prof.id });
                  }}
                  className={
                    "flex flex-wrap items-center gap-2.5 rounded-lg border p-3 " +
                    (isActive ? "border-accent/60 bg-accent/10" : "border-line bg-bg/60")
                  }
                >
                  <div className="min-w-0 flex-1">
                    {isRenaming ? (
                      <input
                        autoFocus
                        aria-label="Rename profile"
                        value={renameDraft}
                        onChange={(event) => setRenameDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") commitRename(prof.id);
                          else if (event.key === "Escape") setRenamingId(null);
                        }}
                        onBlur={() => commitRename(prof.id)}
                        className="h-8 w-full max-w-xs rounded-md border border-accent bg-bg px-2 text-sm outline-none"
                      />
                    ) : (
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-medium">{prof.name}</p>
                        {isActive && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-accent/20 px-2 py-0.5 text-[10px] font-medium text-accent">
                            <Check className="size-3" />
                            Active
                          </span>
                        )}
                      </div>
                    )}
                    <p className="text-xs text-muted">
                      Updated {new Date(prof.updatedAt).toLocaleString()} · {prof.pageCount} {prof.pageCount === 1 ? "page" : "pages"} · {prof.panelCount}{" "}
                      {prof.panelCount === 1 ? "fence" : "fences"}
                      {prof.displaySummary ? ` · ${prof.displaySummary}` : ""}
                    </p>
                  </div>
                  {isActive ? (
                    <button
                      type="button"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-accent/40 bg-surface px-3 text-xs text-accent hover:bg-surface-2"
                      onClick={() => useCanopy.getState().updateActiveProfile()}
                    >
                      <Save className="size-3.5" />
                      Save current
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-fg px-3 text-xs font-medium text-bg hover:opacity-90"
                      onClick={() => useCanopy.getState().switchProfile(prof.id)}
                    >
                      Switch
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Rename ${prof.name}`}
                    className="grid size-8 place-items-center rounded-full border border-line text-muted hover:bg-surface-2 hover:text-fg"
                    onClick={() => {
                      setRenameDraft(prof.name);
                      setRenamingId(prof.id);
                    }}
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${prof.name}`}
                    className="grid size-8 place-items-center rounded-full border border-line text-danger hover:bg-surface-2"
                    onClick={() => useCanopy.getState().deleteProfile(prof.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-line bg-surface p-5">
        <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Snapshots ({snapshots.length})</h2>
        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            useCanopy.getState().saveSnapshot(label);
            setLabel("");
          }}
        >
          <input
            aria-label="Snapshot name"
            value={label}
            placeholder="e.g. Before cleaning Downloads"
            onChange={(event) => setLabel(event.target.value)}
            className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 text-sm outline-none focus-visible:border-accent"
          />
          <button
            type="submit"
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-medium text-accent-ink"
          >
            <Camera className="size-4" />
            Save Snapshot
          </button>
        </form>
        {snapshots.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No snapshots saved yet.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {[...snapshots].reverse().map((snap) => (
              <li
                key={snap.id}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setProfMenu(null);
                  setSnapMenu({ x: event.clientX, y: event.clientY, id: snap.id });
                }}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-bg/60 p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{snap.name}</p>
                  <p className="text-xs text-muted">
                    {new Date(snap.at).toLocaleString()} · {snap.pageCount} {snap.pageCount === 1 ? "page" : "pages"} · {snap.panelCount}{" "}
                    {snap.panelCount === 1 ? "fence" : "fences"}
                  </p>
                </div>
                <button
                  type="button"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs hover:bg-surface-2"
                  onClick={() => useCanopy.getState().restoreSnapshot(snap.id)}
                >
                  <RotateCcw className="size-3.5" />
                  Restore
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${snap.name}`}
                  className="grid size-8 place-items-center rounded-full border border-line text-danger hover:bg-surface-2"
                  onClick={() => useCanopy.getState().deleteSnapshot(snap.id)}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-line bg-surface p-5">
        <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Portable Backup</h2>
        <p className="mt-1 text-xs text-muted">Export or import pages, fences, rules, and appearance as JSON.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-bg px-3.5 text-xs hover:bg-surface-2"
            onClick={exportLayout}
          >
            <Download className="size-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-bg px-3.5 text-xs hover:bg-surface-2"
            onClick={() => importRef.current?.click()}
          >
            <Upload className="size-3.5" />
            Import JSON
          </button>
        </div>
        <input
          ref={importRef}
          type="file"
          accept="application/json,.json"
          aria-label="Import layout file"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            void file.text().then((text) => useCanopy.getState().stageImport(text));
          }}
        />
      </section>
      {profMenu && (() => {
        const prof = profiles.find((p) => p.id === profMenu.id);
        if (!prof) return null;
        const isActive = prof.id === activeProfileId;
        const items: ContextMenuItem[] = [
          isActive
            ? { type: "item", label: "Save current layout", onSelect: () => useCanopy.getState().updateActiveProfile() }
            : { type: "item", label: `Switch to ${prof.name}`, onSelect: () => useCanopy.getState().switchProfile(prof.id) },
          {
            type: "item",
            label: "Rename profile",
            onSelect: () => {
              setRenameDraft(prof.name);
              setRenamingId(prof.id);
            },
          },
          { type: "item", label: "Export JSON", onSelect: exportLayout },
          { type: "separator" },
          { type: "item", label: "Delete profile", danger: true, onSelect: () => useCanopy.getState().deleteProfile(prof.id) },
        ];
        return <ContextMenu x={profMenu.x} y={profMenu.y} items={items} onClose={() => setProfMenu(null)} />;
      })()}
      {snapMenu && (() => {
        const snap = snapshots.find((s) => s.id === snapMenu.id);
        if (!snap) return null;
        return (
          <ContextMenu
            x={snapMenu.x}
            y={snapMenu.y}
            onClose={() => setSnapMenu(null)}
            items={[
              { type: "item", label: "Restore snapshot", onSelect: () => useCanopy.getState().restoreSnapshot(snap.id) },
              { type: "separator" },
              { type: "item", label: "Delete snapshot", danger: true, onSelect: () => useCanopy.getState().deleteSnapshot(snap.id) },
            ]}
          />
        );
      })()}
    </div>
  );
}
