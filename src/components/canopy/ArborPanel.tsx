import { useEffect, useState } from "react";
import { archiveMoves, diskKeepMoves, duplicateGroups, duplicateMoves, joinDisk, reportText, virtualDuplicates, virtualLarge } from "@/lib/canopy/arbor";
import { hashFiles, pickFolder, runningInWindowsApp, scanFolder } from "@/lib/canopy/autostart";
import { formatBytes } from "@/lib/canopy/format";
import { useCanopy } from "@/lib/canopy/store";
import type { DupGroup, LargeFile, Rule } from "@/lib/canopy/types";
import { deskConflicts } from "@/lib/canopy/conflicts";
import { roots } from "@/lib/canopy/vfs";
import { Button } from "./ui";

export function ArborPanel() {
  const nodes = useCanopy((state) => state.nodes);
  const organizer = useCanopy((state) => state.organizer);
  const moves = useCanopy((state) => state.previewMoves);
  const notes = useCanopy((state) => state.previewNotes);
  const skippedIds = useCanopy((state) => state.skippedIds);
  const status = useCanopy((state) => state.status);
  const canUndo = useCanopy((state) => state.lastBatch.length > 0);
  const pages = useCanopy((state) => state.pages);
  const pageId = useCanopy((state) => state.pageId);
  const displays = useCanopy((state) => state.displays);
  const displayId = useCanopy((state) => state.displayId);
  const page = pages.find((item) => item.id === pageId) ?? pages[0];
  const display = displays.find((item) => item.id === displayId) ?? displays[0];
  const conflicts = page && display ? deskConflicts(page.places, display, nodes, organizer) : [];
  const [folder, setFolder] = useState("");
  const [diskFolder, setDiskFolder] = useState("");
  const [largeMb, setLargeMb] = useState(10);
  const [groups, setGroups] = useState<DupGroup[]>([]);
  const [keep, setKeep] = useState<Record<string, string>>({});
  const folders = roots(nodes);
  const windows = runningInWindowsApp();
  const chosen = moves.filter((move) => !move.clash && !skippedIds.includes(move.fileId));

  return (
    <div aria-label="Arbor">
      <div className="px-4 pb-6">
        <h3 className="mt-6 text-xs tracking-wide text-muted uppercase">Arbor</h3>
        <p className="mt-1 text-sm text-muted">First matching rule wins. Move or copy. Nothing is deleted. Apply stays manual.</p>
        {conflicts.length === 0 ? (
          <p className="mt-1 text-sm text-muted">No overlap, edge, or shared-portal conflicts on this display.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1">
            {conflicts.map((conflict) => (
              <li key={conflict.id} className="rounded-lg bg-surface px-3 py-2 text-sm text-danger">
                {conflict.message}
              </li>
            ))}
          </ul>
        )}
        <h3 className="mt-6 text-xs tracking-wide text-muted uppercase">Watched folders</h3>
        <ul className="mt-2 flex flex-col gap-1">
          {folders.map((folderNode) => (
            <li key={folderNode.id}>
              <label className="flex min-h-11 items-center gap-3 rounded-lg px-2 hover:bg-surface">
                <input
                  type="checkbox"
                  className="size-4 accent-accent"
                  checked={organizer.watchIds.includes(folderNode.id)}
                  onChange={() => useCanopy.getState().toggleWatch(folderNode.id)}
                />
                <span>{folderNode.name}</span>
              </label>
            </li>
          ))}
        </ul>
        <form
          className="mt-2 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            useCanopy.getState().addRoot(folder);
            setFolder("");
          }}
        >
          <input
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
            placeholder="New folder"
            aria-label="New folder"
            className="h-11 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          <Button type="submit">Add</Button>
        </form>
        <h3 className="mt-6 text-xs tracking-wide text-muted uppercase">Windows folders</h3>
        <p className="mt-1 text-sm text-muted">
          {windows ? "These folders are read on this PC. Apply moves or copies them, then checks the file landed." : "Saved here. Canopy organizes them when the Windows app is running."}
        </p>
        <ul className="mt-2 flex flex-col gap-1">
          {organizer.diskWatches.map((path) => (
            <li key={path} className="flex min-h-11 items-center gap-2 rounded-lg px-2">
              <span className="min-w-0 flex-1 truncate text-sm">{path}</span>
              <button type="button" className="h-9 shrink-0 rounded-full px-2 text-sm text-danger" onClick={() => useCanopy.getState().removeDiskWatch(path)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        <form
          className="mt-2 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            useCanopy.getState().addDiskWatch(diskFolder);
            setDiskFolder("");
          }}
        >
          <input
            value={diskFolder}
            onChange={(event) => setDiskFolder(event.target.value)}
            placeholder="C:\Users\You\Downloads"
            aria-label="Windows folder"
            className="h-11 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          <Button
            type="button"
            onClick={() => {
              void pickFolder().then((picked) => {
                if (picked) useCanopy.getState().addDiskWatch(picked);
                else if (!windows) useCanopy.setState({ status: "Browse opens on Windows. Type a folder path." });
              });
            }}
          >
            Browse
          </Button>
          <Button type="submit">Add</Button>
        </form>
        <div className="mt-4 flex flex-col gap-2">
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-accent"
              checked={organizer.recursive}
              onChange={(event) => useCanopy.getState().patchOrganizer({ recursive: event.target.checked })}
            />
            Include subfolders
          </label>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-accent"
              checked={organizer.auto}
              onChange={(event) => useCanopy.getState().patchOrganizer({ auto: event.target.checked })}
            />
            Auto lists matches every 30 seconds. Apply stays manual.
          </label>
        </div>
        <h3 className="mt-6 text-xs tracking-wide text-muted uppercase">Rules</h3>
        <p className="mt-1 text-sm text-muted">Tokens: {"{watch} {year} {month} {day} {ext} {stem}"}</p>
        <ul className="mt-2 flex flex-col gap-2">
          {organizer.rules.map((rule, index) => (
            <RuleRow key={rule.id} rule={rule} index={index} count={organizer.rules.length} />
          ))}
        </ul>
        <Button className="mt-3" onClick={() => useCanopy.getState().addRule()}>
          Custom rule
        </Button>
        <h3 className="mt-6 text-xs tracking-wide text-muted uppercase">Skip</h3>
        <textarea
          value={organizer.excludes}
          rows={3}
          aria-label="Skip patterns"
          onChange={(event) => useCanopy.getState().patchOrganizer({ excludes: event.target.value })}
          className="mt-2 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        <h3 className="mt-6 text-xs tracking-wide text-muted uppercase">Preview</h3>
        <p className="mt-1 text-sm text-muted" aria-live="polite">
          {status || "Nothing previewed yet."}
        </p>
        <ul className="mt-2 flex flex-col">
          {moves.map((move) => {
            const on = !move.clash && !skippedIds.includes(move.fileId);
            return (
              <li key={move.fileId + move.toPath} className="border-b border-line py-2 text-sm">
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-1 size-4 accent-accent" checked={on} disabled={move.clash} onChange={() => useCanopy.getState().toggleSkipped(move.fileId)} />
                  <span className="min-w-0">
                    <span className="text-accent">{move.action === "copy" ? "Copy" : "Move"} · {move.rule}</span> {move.name}
                    <span className="mt-0.5 block truncate text-xs text-muted">{move.fromPath} → {move.toPath}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {notes.length > 0 && (
          <ul className="mt-3 flex flex-col gap-1">
            {notes.map((item) => (
              <li key={`${item.kind}-${item.path}`} className="text-xs text-muted">
                {labelNote(item.kind)} · {item.name}
              </li>
            ))}
          </ul>
        )}
        <Review organizerMin={organizer.duplicateMinMb} groups={groups} keep={keep} setKeep={setKeep} setGroups={setGroups} largeMb={largeMb} setLargeMb={setLargeMb} windows={windows} />
      </div>
      <footer className="flex flex-wrap gap-2 border-t border-line p-3">
        <Button onClick={() => useCanopy.getState().preview()}>Preview</Button>
        <Button tone="solid" onClick={() => useCanopy.getState().requestApply()} disabled={chosen.length === 0}>
          Apply {chosen.length > 0 ? chosen.length : ""}
        </Button>
        <Button onClick={() => useCanopy.getState().undo()} disabled={!canUndo}>
          Undo
        </Button>
      </footer>
    </div>
  );
}

function RuleRow({ rule, index, count }: { rule: Rule; index: number; count: number }) {
  const [open, setOpen] = useState(false);
  const patch = (next: Partial<Rule>) => useCanopy.getState().patchRule(rule.id, next);
  return (
    <li className="rounded-xl border border-line p-3">
      <div className="flex items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-3">
          <input type="checkbox" className="size-4 accent-accent" checked={rule.enabled} onChange={(event) => patch({ enabled: event.target.checked })} />
          <span className="truncate font-medium">{rule.name}</span>
        </label>
        <button type="button" className="h-9 rounded-full px-2 text-sm text-muted" onClick={() => setOpen((value) => !value)}>
          {open ? "Close" : "Edit"}
        </button>
      </div>
      <p className="mt-1 truncate pl-7 text-xs text-muted">{rule.dest}</p>
      {open && (
        <div className="mt-3 grid gap-2">
          <input aria-label="Rule name" value={rule.name} onChange={(event) => patch({ name: event.target.value })} className="h-11 rounded-lg border border-line bg-bg px-3 text-sm outline-none" />
          <input aria-label="Name contains" value={rule.contains} placeholder="Name contains" onChange={(event) => patch({ contains: event.target.value })} className="h-11 rounded-lg border border-line bg-bg px-3 text-sm outline-none" />
          <input aria-label="Regex" value={rule.regex} placeholder="Regex" onChange={(event) => patch({ regex: event.target.value })} className="h-11 rounded-lg border border-line bg-bg px-3 text-sm outline-none" />
          <input
            aria-label="Extensions"
            value={rule.exts.join(", ")}
            placeholder="Extensions, comma separated"
            onChange={(event) =>
              patch({
                exts: event.target.value
                  .split(",")
                  .map((part) => part.trim().replace(/^\./, ""))
                  .filter(Boolean),
              })
            }
            className="h-11 rounded-lg border border-line bg-bg px-3 text-sm outline-none"
          />
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-xs text-muted">
              Minimum MB
              <input
                aria-label="Minimum megabytes"
                type="number"
                min={0}
                step={1}
                value={rule.minMb}
                onChange={(event) => patch({ minMb: Math.max(0, Number(event.target.value) || 0) })}
                className="h-11 rounded-lg border border-line bg-bg px-3 text-sm text-fg outline-none"
              />
            </label>
            <label className="grid gap-1 text-xs text-muted">
              Older than days
              <input
                aria-label="Older than days"
                type="number"
                min={0}
                step={1}
                value={rule.olderDays}
                onChange={(event) => patch({ olderDays: Math.max(0, Number(event.target.value) || 0) })}
                className="h-11 rounded-lg border border-line bg-bg px-3 text-sm text-fg outline-none"
              />
            </label>
          </div>
          <input aria-label="Destination" value={rule.dest} onChange={(event) => patch({ dest: event.target.value })} className="h-11 rounded-lg border border-line bg-bg px-3 text-sm outline-none" />
          <label className="grid gap-1 text-xs text-muted">
            Action
            <select
              aria-label="Action"
              value={rule.action === "copy" ? "copy" : "move"}
              onChange={(event) => patch({ action: event.target.value === "copy" ? "copy" : "move" })}
              className="h-11 rounded-lg border border-line bg-bg px-2 text-sm text-fg"
            >
              <option value="move">Move</option>
              <option value="copy">Copy</option>
            </select>
          </label>
          <div className="flex gap-2">
            <button type="button" className="h-11 flex-1 rounded-full border border-line text-sm disabled:opacity-40" disabled={index === 0} onClick={() => useCanopy.getState().moveRule(rule.id, -1)}>
              Up
            </button>
            <button type="button" className="h-11 flex-1 rounded-full border border-line text-sm disabled:opacity-40" disabled={index === count - 1} onClick={() => useCanopy.getState().moveRule(rule.id, 1)}>
              Down
            </button>
            <button type="button" className="h-11 flex-1 rounded-full border border-line text-sm text-danger" onClick={() => useCanopy.getState().removeRule(rule.id)}>
              Delete
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

function labelNote(kind: string): string {
  if (kind === "settled") return "Already there";
  if (kind === "clash") return "Name clash";
  if (kind === "skipped") return "Skipped";
  if (kind === "fresh") return "Still arriving";
  return "Unmatched";
}

function watchOf(path: string, watches: string[]): string {
  const normalized = path.replace(/\\/g, "/").toLowerCase();
  return watches.find((watch) => normalized.startsWith(watch.replace(/\\/g, "/").replace(/\/$/, "").toLowerCase())) ?? watches[0] ?? "";
}

function stage(moves: ReturnType<typeof archiveMoves>) {
  if (moves.length === 0) {
    useCanopy.setState({ status: "Nothing to move." });
    return;
  }
  useCanopy.setState({ previewMoves: moves, skippedIds: [], previewNotes: [] });
  useCanopy.getState().requestApply();
}

function Review({
  groups,
  keep,
  setKeep,
  setGroups,
  largeMb,
  setLargeMb,
  windows,
}: {
  organizerMin: number;
  groups: DupGroup[];
  keep: Record<string, string>;
  setKeep: (next: Record<string, string>) => void;
  setGroups: (next: DupGroup[]) => void;
  largeMb: number;
  setLargeMb: (next: number) => void;
  windows: boolean;
}) {
  const nodes = useCanopy((state) => state.nodes);
  const organizer = useCanopy((state) => state.organizer);
  const large = virtualLarge(nodes, organizer, largeMb);
  const [pickedLarge, setPickedLarge] = useState<string[]>([]);
  const [diskLarge, setDiskLarge] = useState<LargeFile[]>([]);
  const watches = organizer.diskWatches.join("\n");

  useEffect(() => {
    if (!windows || !watches) {
      setDiskLarge([]);
      return;
    }
    let cancel = false;
    void (async () => {
      const rows: LargeFile[] = [];
      for (const watch of watches.split("\n")) {
        const scanned = await scanFolder(watch, organizer.recursive).catch(() => []);
        if (cancel) return;
        for (const file of scanned) {
          const path = joinDisk(watch, file.rel);
          rows.push({ id: `disk:${path}`, name: file.name, path, size: file.size, parentId: null, watchId: watch });
        }
      }
      if (!cancel) setDiskLarge(rows);
    })();
    return () => {
      cancel = true;
    };
  }, [windows, watches, organizer.recursive]);

  const shown = [...large, ...diskLarge.filter((file) => file.size >= Math.max(0, largeMb) * 1024 * 1024)].sort(
    (left, right) => right.size - left.size || left.name.localeCompare(right.name),
  );

  function archiveRel(): string {
    const trimmed = organizer.archiveDir.trim().replace(/^\{watch\}[\\/]?/i, "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    return trimmed || "Archive";
  }

  async function findCopies() {
    const found = [...virtualDuplicates(nodes, organizer)];
    if (windows) {
      for (const watch of organizer.diskWatches) {
        const scanned = await scanFolder(watch, organizer.recursive).catch((err: unknown) => {
          useCanopy.setState({ status: err instanceof Error ? err.message : "Could not read that folder." });
          return [];
        });
        const paths = scanned.map((file) => joinDisk(watch, file.rel)).slice(0, 400);
        const hashed = [];
        for (let index = 0; index < paths.length; index += 80) {
          hashed.push(...(await hashFiles(paths.slice(index, index + 80))));
        }
        const minBytes = Math.max(0, organizer.duplicateMinMb) * 1024 * 1024;
        found.push(
          ...duplicateGroups(
            hashed
              .filter((row) => row.hash)
              .map((row) => ({
                id: `disk:${row.path}`,
                name: row.path.split(/[\\/]/).pop() || row.path,
                path: row.path,
                size: row.size,
                hash: row.hash,
              })),
            minBytes,
          ),
        );
      }
    }
    const nextKeep: Record<string, string> = {};
    for (const group of found) nextKeep[group.hash] = group.files[0]?.id ?? "";
    setKeep(nextKeep);
    setGroups(found);
    useCanopy.setState({ status: found.length ? `${found.length} duplicate groups` : "No exact copies in the watched folders." });
  }

  function downloadReport() {
    const blob = new Blob([reportText(organizer.history)], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "canopy-arbor-report.txt";
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mt-6 grid gap-6">
      <section className="grid gap-2">
        <h3 className="text-xs tracking-wide text-muted uppercase">Duplicates</h3>
        <p className="text-sm text-muted">Exact copies only. Keep one, move the rest. Nothing is deleted.</p>
        <label className="flex items-center gap-2 text-sm">
          Ignore smaller than
          <input
            aria-label="Duplicate minimum megabytes"
            type="number"
            min={0}
            value={organizer.duplicateMinMb}
            onChange={(event) => useCanopy.getState().patchOrganizer({ duplicateMinMb: Math.max(0, Number(event.target.value) || 0) })}
            className="h-11 w-20 rounded-lg border border-line bg-bg px-2 text-sm"
          />
          MB
        </label>
        <Button onClick={() => void findCopies()}>Find copies</Button>
        {groups.map((group) => (
          <div key={group.hash} className="rounded-xl border border-line p-2">
            <p className="text-xs text-muted">{formatBytes(group.size)} · {group.files.length} copies</p>
            {group.files.map((file) => (
              <label key={file.id} className="flex min-h-9 items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={group.hash}
                  checked={(keep[group.hash] ?? group.files[0]?.id) === file.id}
                  onChange={() => setKeep({ ...keep, [group.hash]: file.id })}
                />
                <span className="truncate">{file.path}</span>
              </label>
            ))}
            <Button
              className="mt-2"
              onClick={() => {
                const keepId = keep[group.hash] ?? group.files[0]?.id ?? "";
                const virtual = duplicateMoves(group, keepId, nodes, organizer);
                const diskFiles = group.files.filter((file) => file.id.startsWith("disk:") && file.id !== keepId);
                const disk = diskKeepMoves(
                  diskFiles.map((file) => ({ from: file.path, name: file.name, watch: watchOf(file.path, organizer.diskWatches) })),
                  "Duplicates",
                );
                stage([...virtual, ...disk]);
              }}
            >
              Move the other copies
            </Button>
          </div>
        ))}
      </section>
      <section className="grid gap-2">
        <h3 className="text-xs tracking-wide text-muted uppercase">Large files</h3>
        <p className="text-sm text-muted">Move into the archive folder. Nothing is deleted.</p>
        <label className="flex items-center gap-2 text-sm">
          At least
          <input aria-label="Large file minimum megabytes" type="number" min={0} value={largeMb} onChange={(event) => setLargeMb(Math.max(0, Number(event.target.value) || 0))} className="h-11 w-20 rounded-lg border border-line bg-bg px-2 text-sm" />
          MB
        </label>
        <input
          aria-label="Archive folder"
          value={organizer.archiveDir}
          onChange={(event) => useCanopy.getState().patchOrganizer({ archiveDir: event.target.value })}
          className="h-11 rounded-lg border border-line bg-bg px-3 text-sm outline-none"
        />
        <ul>
          {shown.map((file) => (
            <li key={file.id}>
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-accent"
                  checked={pickedLarge.includes(file.id)}
                  onChange={() => setPickedLarge((current) => (current.includes(file.id) ? current.filter((id) => id !== file.id) : [...current, file.id]))}
                />
                <span className="w-16 shrink-0 text-xs text-muted">{formatBytes(file.size)}</span>
                <span className="truncate">{file.name}</span>
              </label>
            </li>
          ))}
        </ul>
        <Button
          onClick={() => {
            const picked = shown.filter((file) => pickedLarge.includes(file.id));
            const virtual = archiveMoves(
              picked.filter((file) => !file.id.startsWith("disk:")),
              nodes,
              organizer,
            );
            const disk = diskKeepMoves(
              picked
                .filter((file) => file.id.startsWith("disk:"))
                .map((file) => ({ from: file.path, name: file.name, watch: file.watchId })),
              archiveRel(),
            );
            stage([...virtual, ...disk]);
          }}
        >
          Move to archive
        </Button>
      </section>
      <section className="grid gap-2">
        <h3 className="text-xs tracking-wide text-muted uppercase">History</h3>
        {organizer.history.length === 0 ? (
          <p className="text-sm text-muted">No runs yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {organizer.history.slice(-8).reverse().map((run) => (
              <li key={run.id} className="text-sm">
                <span className="text-fg">{run.summary}</span>
                <span className="mt-0.5 block text-xs text-muted">{run.lines.slice(0, 4).join(" · ")}</span>
              </li>
            ))}
          </ul>
        )}
        <Button onClick={downloadReport}>Download report</Button>
      </section>
    </div>
  );
}
