import { useEffect, useRef, useState } from "react";
import { HelpCircle } from "lucide-react";
import {
  applyFolderStructure,
  archiveMoves,
  diskKeepMoves,
  duplicateGroups,
  duplicateMoves,
  joinDisk,
  renderDestTemplate,
  reportText,
  ruleHasCondition,
  virtualDuplicates,
  virtualLarge,
  type FolderStructureMode,
} from "@/lib/canopy/organizer";
import { getWindowsFolders, hashFiles, pickFolder, revealInExplorer, runningInWindowsApp, scanFolder } from "@/lib/canopy/windows";
import { formatBytes } from "@/lib/canopy/format";
import { useCanopy } from "@/lib/canopy/store";
import type { DupGroup, FsNode, LargeFile, PlannedMove, Rule } from "@/lib/canopy/types";
import { deskConflicts } from "@/lib/canopy/conflicts";
import { roots } from "@/lib/canopy/vfs";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { Button } from "./ui";

const STRUCTURE_MODES: Array<{ id: FolderStructureMode; label: string; short: string }> = [
  { id: "flat", label: "Flat (no date)", short: "No date" },
  { id: "year", label: "By Year", short: "+ Year" },
  { id: "year-month", label: "By Year-Month", short: "+ Year-Month" },
  { id: "ext", label: "By Extension", short: "+ Ext" },
];

function previewDestExample(dest: string, exts: string[]): string {
  const sampleExt = exts[0]?.trim().replace(/^\./, "") || "pdf";
  const sampleFile: FsNode = {
    id: "sample",
    parentId: null,
    name: `example.${sampleExt}`,
    kind: "file",
    size: 1024,
    mtime: Math.floor(new Date("2026-10-15T12:00:00Z").getTime() / 1000),
  };
  const watchStub: FsNode = { id: "w", parentId: null, name: "Downloads", kind: "dir", size: 0, mtime: sampleFile.mtime };
  const rendered = renderDestTemplate(dest || "{watch}/Sorted", sampleFile, watchStub, "Downloads")
    .replace(/\\/g, "/")
    .replace(/\/+$/, "");
  return `${rendered}/${sampleFile.name}`;
}

function SelectAllCheckbox({
  checked,
  indeterminate,
  label,
  onChange,
}: {
  checked: boolean;
  indeterminate?: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate && !checked;
  }, [indeterminate, checked]);
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted hover:text-fg">
      <input
        ref={ref}
        type="checkbox"
        className="size-3.5 accent-accent"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

type OrganizerTab = "rules" | "duplicates" | "large" | "history";

function regexError(pattern: string): string | null {
  const trimmed = pattern.trim();
  if (!trimmed) return null;
  try {
    new RegExp(trimmed, "i");
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : "Invalid regular expression.";
  }
}

export function OrganizerPanel() {
  const nodes = useCanopy((state) => state.nodes);
  const organizer = useCanopy((state) => state.organizer);
  const hasDismissedAutoSortGuide = useCanopy((state) => state.hasDismissedAutoSortGuide);
  const moves = useCanopy((state) => state.previewMoves);
  const notes = useCanopy((state) => state.previewNotes);
  const skippedIds = useCanopy((state) => state.skippedIds);
  const previewSummary = useCanopy((state) => state.previewSummary);
  const undoStack = useCanopy((state) => state.undoStack);
  const lastBatch = useCanopy((state) => state.lastBatch);
  const pages = useCanopy((state) => state.pages);
  const pageId = useCanopy((state) => state.pageId);
  const displays = useCanopy((state) => state.displays);
  const displayId = useCanopy((state) => state.displayId);
  const page = pages.find((item) => item.id === pageId) ?? pages[0];
  const display = displays.find((item) => item.id === displayId) ?? displays[0];
  const conflicts = page && display ? deskConflicts(page.places, display, nodes, organizer) : [];
  const [tab, setTab] = useState<OrganizerTab>("rules");
  const [folder, setFolder] = useState("");
  const [diskFolder, setDiskFolder] = useState("");
  const [largeMb, setLargeMb] = useState(10);
  const [groups, setGroups] = useState<DupGroup[]>([]);
  const [keep, setKeep] = useState<Record<string, string>>({});
  const [newlyAddedId, setNewlyAddedId] = useState<string | null>(null);
  const [watchMenu, setWatchMenu] = useState<{ x: number; y: number; path: string } | null>(null);
  const [moveMenu, setMoveMenu] = useState<{ x: number; y: number; move: PlannedMove } | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const folders = roots(nodes);
  const windows = runningInWindowsApp();
  const selectable = moves.filter((move) => !move.clash);
  const chosen = selectable.filter((move) => !skippedIds.includes(move.fileId));
  const allSelected = selectable.length > 0 && chosen.length === selectable.length;
  const someSelected = chosen.length > 0 && chosen.length < selectable.length;
  const enabledRuleCount = organizer.rules.filter((r) => r.enabled).length;
  const allRulesEnabled = organizer.rules.length > 0 && enabledRuleCount === organizer.rules.length;
  const someRulesEnabled = enabledRuleCount > 0 && enabledRuleCount < organizer.rules.length;
  const undoCount = undoStack.at(-1)?.length ?? lastBatch.length;

  function runPreview() {
    setTab("rules");
    void useCanopy.getState().preview().then(() => {
      previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  const groupedMoves = moves.reduce<Array<{ rule: string; items: PlannedMove[] }>>((acc, move) => {
    const existing = acc.find((group) => group.rule === move.rule);
    if (existing) existing.items.push(move);
    else acc.push({ rule: move.rule, items: [move] });
    return acc;
  }, []);

  return (
    <div aria-label="Auto-Sort Organizer" className="flex h-full min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-line bg-bg px-6 pt-5">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-semibold tracking-tight text-fg">Auto-Sort</h1>
              <p className="mt-1 text-sm text-muted">
                Sort watched folders with rules, duplicate checks, and large-file archiving. Moves or copies only — never deletes.
              </p>
            </div>
            {tab === "rules" && (
              <button
                type="button"
                onClick={() => useCanopy.getState().setAutoSortGuideDismissed(!hasDismissedAutoSortGuide)}
                aria-expanded={!hasDismissedAutoSortGuide}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-medium text-muted hover:bg-surface-2 hover:text-fg"
              >
                <HelpCircle className="size-3.5 text-accent" />
                {hasDismissedAutoSortGuide ? "How it works" : "Hide guide"}
              </button>
            )}
          </div>
          <div className="flex max-w-md gap-1 pb-3" role="tablist" aria-label="Organizer sections">
            {(
              [
                ["rules", "Rules"],
                ["duplicates", "Duplicates"],
                ["large", "Large Files"],
                ["history", "History"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={
                  (tab === id
                    ? "bg-surface-2 text-fg ring-1 ring-white/15 "
                    : "border border-line bg-surface text-muted hover:bg-surface-2/60 hover:text-fg ") +
                  "h-8 flex-1 rounded-full px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent"
                }
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-6 pb-6">
        <div className="mx-auto w-full max-w-4xl">
        {tab === "rules" && (
          <div>
            {!hasDismissedAutoSortGuide && (
              <div
                aria-label="How Auto-Sort Works"
                className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/30 bg-surface/80 px-3.5 py-2 text-xs text-muted"
              >
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span><strong className="text-accent">1.</strong> Pick folder</span>
                  <span aria-hidden="true" className="text-line">→</span>
                  <span><strong className="text-accent">2.</strong> Review rules (top match wins)</span>
                  <span aria-hidden="true" className="text-line">→</span>
                  <span><strong className="text-accent">3.</strong> Preview</span>
                  <span aria-hidden="true" className="text-line">→</span>
                  <span><strong className="text-accent">4.</strong> Apply or Undo</span>
                </span>
                <button
                  type="button"
                  className="shrink-0 rounded-md px-2 py-0.5 text-xs text-muted hover:bg-surface-2 hover:text-fg"
                  onClick={() => useCanopy.getState().setAutoSortGuideDismissed(true)}
                >
                  Dismiss
                </button>
              </div>
            )}
            {conflicts.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1">
                {conflicts.map((conflict) => (
                  <li
                    key={conflict.id}
                    className={
                      conflict.kind === "rule"
                        ? "rounded-lg bg-surface px-2.5 py-1.5 text-xs text-danger"
                        : "rounded-lg bg-surface px-2.5 py-1.5 text-xs text-muted"
                    }
                  >
                    {conflict.message}
                  </li>
                ))}
              </ul>
            )}

            {!windows && (
              <>
                <h3 className="mt-4 text-xs tracking-wide text-muted uppercase">Watched folders</h3>
                <ul className="mt-1.5 flex flex-col gap-1">
                  {folders.map((folderNode) => (
                    <li key={folderNode.id}>
                      <label className="flex min-h-9 items-center gap-2.5 rounded-lg px-2 hover:bg-surface">
                        <input
                          type="checkbox"
                          className="size-4 accent-accent"
                          checked={organizer.watchIds.includes(folderNode.id)}
                          onChange={() => useCanopy.getState().toggleWatch(folderNode.id)}
                        />
                        <span className="min-w-0 flex-1 truncate text-sm">{folderNode.name}</span>
                        <span className="rounded-full border border-line px-1.5 py-0.5 text-[10px] text-muted">Sample</span>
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
                    placeholder="New sample folder"
                    aria-label="New folder"
                    className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-sm outline-none focus-visible:border-accent"
                  />
                  <Button className="h-9 text-xs" type="submit">
                    Add
                  </Button>
                </form>
              </>
            )}

            <div className="mt-4 flex items-center justify-between gap-2">
              <h3 className="text-xs tracking-wide text-muted uppercase">Windows folders</h3>
              {windows && (
                <button
                  type="button"
                  className="text-xs text-accent hover:underline"
                  onClick={() => {
                    void getWindowsFolders().then((f) => {
                      if (f?.downloads) {
                        useCanopy.getState().addDiskWatch(f.downloads);
                        useCanopy.setState({ status: `Added ${f.downloads} to Auto-Sort.` });
                      } else {
                        useCanopy.setState({ status: "Could not locate your Windows Downloads folder." });
                      }
                    });
                  }}
                >
                  Add Downloads folder
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-muted">
              {windows ? "Watched on this PC with instant event notifications." : "Saved here. Organized when the Windows app runs."}
            </p>
            <ul className="mt-1.5 flex flex-col gap-1">
              {organizer.diskWatches.map((path) => (
                <li
                  key={path}
                  className="flex min-h-9 items-center gap-2 rounded-lg bg-surface/60 px-2"
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setMoveMenu(null);
                    setWatchMenu({ x: event.clientX, y: event.clientY, path });
                  }}
                >
                  <span className="min-w-0 flex-1 truncate text-xs">{path}</span>
                  <span className="shrink-0 rounded-full border border-line px-1.5 py-0.5 text-[10px] text-muted">Local</span>
                  <button type="button" className="h-7 shrink-0 rounded-full px-1.5 text-xs text-danger hover:bg-surface-2" onClick={() => useCanopy.getState().removeDiskWatch(path)}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <form
              className="mt-2 flex gap-1.5"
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
                className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-xs outline-none focus-visible:border-accent"
              />
              <Button
                className="h-9 px-2.5 text-xs"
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
              <Button className="h-9 px-2.5 text-xs" type="submit">
                Add
              </Button>
            </form>

            <div className="mt-3 flex flex-col gap-1.5">
              <label className="flex min-h-8 items-center gap-2.5 text-xs">
                <input
                  type="checkbox"
                  className="size-4 accent-accent"
                  checked={organizer.recursive}
                  onChange={(event) => useCanopy.getState().patchOrganizer({ recursive: event.target.checked })}
                />
                Include subfolders
              </label>
              <label className="flex min-h-8 items-center gap-2.5 text-xs">
                <input
                  type="checkbox"
                  className="size-4 accent-accent"
                  checked={organizer.auto}
                  onChange={(event) => {
                    const on = event.target.checked;
                    useCanopy.getState().patchOrganizer(on ? { auto: true } : { auto: false, autoApply: false });
                  }}
                />
                Auto-refresh preview on folder changes
              </label>
              <label className="flex min-h-8 items-center gap-2.5 pl-6 text-xs">
                <input
                  type="checkbox"
                  className="size-4 accent-accent"
                  checked={organizer.autoApply === true}
                  onChange={(event) => {
                    const on = event.target.checked;
                    useCanopy.getState().patchOrganizer(on ? { auto: true, autoApply: true } : { autoApply: false });
                  }}
                />
                <span>
                  Automatically apply rules in background{" "}
                  <span className="text-muted">(moves matching files automatically with full Undo history)</span>
                </span>
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <h3 className="text-xs tracking-wide text-muted uppercase">Rules</h3>
                {organizer.rules.length > 0 && (
                  <SelectAllCheckbox
                    checked={allRulesEnabled}
                    indeterminate={someRulesEnabled}
                    label="Select all"
                    onChange={(next) => useCanopy.getState().setAllRulesEnabled(next)}
                  />
                )}
              </div>
              <button
                type="button"
                className="text-xs font-medium text-accent hover:underline"
                onClick={() => {
                  const id = useCanopy.getState().addRule();
                  setNewlyAddedId(id);
                }}
              >
                + Custom rule
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-line/70 bg-surface/50 px-2.5 py-2">
              <span className="mr-1 text-[11px] font-medium text-muted">Folder structure (all rules):</span>
              {STRUCTURE_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => useCanopy.getState().applyStructureToAllRules(m.id)}
                  className="h-6 rounded-full border border-line bg-bg px-2.5 text-[11px] text-fg/90 hover:border-accent/60 hover:bg-surface-2"
                >
                  {m.label}
                </button>
              ))}
            </div>
            <ul className="mt-2 flex flex-col gap-2">
              {organizer.rules.map((rule, index) => (
                <RuleRow
                  key={rule.id}
                  rule={rule}
                  index={index}
                  count={organizer.rules.length}
                  defaultOpen={rule.id === newlyAddedId}
                  windows={windows}
                  onDuplicate={(id) => {
                    const dupId = useCanopy.getState().duplicateRule(id);
                    if (dupId) setNewlyAddedId(dupId);
                  }}
                />
              ))}
            </ul>

            <h3 className="mt-4 text-xs tracking-wide text-muted uppercase">Skip patterns</h3>
            <textarea
              value={organizer.excludes}
              rows={4}
              aria-label="Skip patterns"
              onChange={(event) => useCanopy.getState().patchOrganizer({ excludes: event.target.value })}
              className="mt-1.5 w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-xs outline-none focus-visible:border-accent"
            />

            <div ref={previewRef} className="mt-4 scroll-mt-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <h3 className="text-xs tracking-wide text-muted uppercase">Preview</h3>
                {selectable.length > 0 && (
                  <SelectAllCheckbox
                    checked={allSelected}
                    indeterminate={someSelected}
                    label={`Select all (${chosen.length}/${selectable.length})`}
                    onChange={(next) => useCanopy.getState().setAllMovesSelected(next)}
                  />
                )}
              </div>
            </div>
            <p className="mt-1 text-xs text-muted" aria-live="polite">
              {previewSummary || "No preview yet."}
            </p>
            {groupedMoves.length > 0 && (
              <div className="mt-2 flex flex-col gap-3">
                {groupedMoves.map((group) => {
                  const groupSelectable = group.items.filter((m) => !m.clash);
                  const groupChecked = groupSelectable.filter((m) => !skippedIds.includes(m.fileId));
                  const groupAll = groupSelectable.length > 0 && groupChecked.length === groupSelectable.length;
                  const groupSome = groupChecked.length > 0 && groupChecked.length < groupSelectable.length;
                  return (
                    <div key={group.rule} className="rounded-lg border border-line/80 bg-surface/40 p-2">
                      <div className="mb-1 flex items-center justify-between gap-2 text-xs font-medium text-accent">
                        <div className="flex items-center gap-2">
                          {groupSelectable.length > 0 && (
                            <SelectAllCheckbox
                              checked={groupAll}
                              indeterminate={groupSome}
                              label={group.rule}
                              onChange={(next) => useCanopy.getState().setRuleMovesSelected(group.rule, next)}
                            />
                          )}
                          {groupSelectable.length === 0 && <span>{group.rule}</span>}
                        </div>
                        <span className="text-muted">{groupChecked.length}/{group.items.length}</span>
                      </div>
                      <ul className="flex flex-col divide-y divide-line/60">
                        {group.items.map((move) => {
                          const on = !move.clash && !skippedIds.includes(move.fileId);
                          return (
                            <li
                              key={move.fileId + move.toPath}
                              className="py-1.5 text-xs"
                              onContextMenu={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                setWatchMenu(null);
                                setMoveMenu({ x: event.clientX, y: event.clientY, move });
                              }}
                            >
                              <label className="flex items-start gap-2">
                                <input
                                  type="checkbox"
                                  className="mt-0.5 size-3.5 accent-accent"
                                  checked={on}
                                  disabled={move.clash}
                                  onChange={() => useCanopy.getState().toggleSkipped(move.fileId)}
                                />
                                <span className="min-w-0">
                                  <span className="font-medium text-fg">{move.name}</span>{" "}
                                  <span className="text-[10px] text-muted uppercase">{move.action}</span>
                                  <span className="mt-0.5 block truncate text-[11px] text-muted">
                                    {move.fromPath} → {move.toPath}
                                  </span>
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
            {notes.length > 0 && (
              <details className="mt-2 rounded-lg border border-line/70 px-2.5 py-1.5">
                <summary className="cursor-pointer text-xs text-muted">Other files ({notes.length})</summary>
                <ul className="mt-1.5 flex flex-col gap-1">
                  {notes.map((item) => (
                    <li key={`${item.kind}-${item.path}`} className="text-[11px] text-muted">
                      {labelNote(item.kind)} · {item.name}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        {tab === "duplicates" && (
          <DuplicatesTab groups={groups} keep={keep} setKeep={setKeep} setGroups={setGroups} windows={windows} />
        )}

        {tab === "large" && <LargeFilesTab largeMb={largeMb} setLargeMb={setLargeMb} windows={windows} />}

        {tab === "history" && <HistoryTab />}
        </div>
      </div>

      <footer className="shrink-0 border-t border-line bg-surface/80 px-6 py-3 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-4xl items-center gap-2.5">
          {tab === "rules" ? (
            <>
              <Button className="h-9 px-5 text-xs" onClick={runPreview}>
                Preview
              </Button>
              <Button
                tone="solid"
                className="h-9 px-5 text-xs"
                onClick={() => useCanopy.getState().requestApply()}
                disabled={chosen.length === 0}
              >
                Apply {chosen.length > 0 ? `(${chosen.length})` : ""}
              </Button>
            </>
          ) : (
            <span className="text-xs text-muted">
              {tab === "duplicates"
                ? "Click Find copies above, then move extras safely."
                : tab === "large"
                  ? "Check files above to move them into your archive folder."
                  : "Review past runs or download a text report."}
            </span>
          )}
          <Button
            className="ml-auto h-9 px-4 text-xs"
            title={undoStack.length > 1 ? `${undoStack.length} batches in undo stack` : "Undo last batch"}
            onClick={() => void useCanopy.getState().undo()}
            disabled={undoCount === 0}
          >
            Undo{undoCount > 0 ? ` (${undoCount})` : ""}
          </Button>
        </div>
      </footer>
      {watchMenu && (
        <ContextMenu
          x={watchMenu.x}
          y={watchMenu.y}
          onClose={() => setWatchMenu(null)}
          items={
            [
              { type: "item", label: "Run Preview", onSelect: runPreview },
              ...(windows
                ? [
                    {
                      type: "item" as const,
                      label: "Open in File Explorer",
                      onSelect: () => void revealInExplorer(watchMenu.path),
                    },
                  ]
                : []),
              { type: "separator" },
              {
                type: "item",
                label: "Remove folder",
                danger: true,
                onSelect: () => useCanopy.getState().removeDiskWatch(watchMenu.path),
              },
            ] as ContextMenuItem[]
          }
        />
      )}
      {moveMenu && (
        <ContextMenu
          x={moveMenu.x}
          y={moveMenu.y}
          onClose={() => setMoveMenu(null)}
          items={
            [
              {
                type: "item",
                label: skippedIds.includes(moveMenu.move.fileId) ? "Include in Apply" : "Skip this file",
                disabled: moveMenu.move.clash,
                onSelect: () => useCanopy.getState().toggleSkipped(moveMenu.move.fileId),
              },
              ...(windows && moveMenu.move.diskFrom
                ? [
                    {
                      type: "item" as const,
                      label: "Show in File Explorer",
                      onSelect: () => void revealInExplorer(moveMenu.move.diskFrom!),
                    },
                  ]
                : []),
              {
                type: "item",
                label: "Copy destination path",
                onSelect: () => {
                  void navigator.clipboard?.writeText(moveMenu.move.toPath);
                  useCanopy.setState({ status: "Copied destination path." });
                },
              },
            ] as ContextMenuItem[]
          }
        />
      )}
    </div>
  );
}

function RuleRow({
  rule,
  index,
  count,
  defaultOpen = false,
  windows = false,
  onDuplicate,
}: {
  rule: Rule;
  index: number;
  count: number;
  defaultOpen?: boolean;
  windows?: boolean;
  onDuplicate: (id: string) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [extsDraft, setExtsDraft] = useState(() => rule.exts.join(", "));
  const [ruleMenu, setRuleMenu] = useState<{ x: number; y: number } | null>(null);
  const patch = (next: Partial<Rule>) => useCanopy.getState().patchRule(rule.id, next);
  const badRegex = regexError(rule.regex);
  const missingCondition = rule.enabled && !ruleHasCondition(rule);

  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);

  const ruleExtsKey = rule.exts.join(",");
  useEffect(() => {
    setExtsDraft((cur) => {
      const parsedCur = cur
        .split(/[,;]+/)
        .map((p) => p.trim().replace(/^\./, ""))
        .filter(Boolean)
        .join(",");
      return parsedCur === ruleExtsKey ? cur : rule.exts.join(", ");
    });
  }, [ruleExtsKey, rule.exts]);

  const exampleOut = previewDestExample(rule.dest, rule.exts);

  return (
    <li
      className={"rounded-xl border p-2.5 " + (badRegex ? "border-danger" : missingCondition ? "border-amber-500/60" : "border-line")}
      onContextMenu={(event) => {
        if ((event.target as HTMLElement).closest("input, textarea, select")) return;
        event.preventDefault();
        event.stopPropagation();
        setRuleMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <div className="flex items-center gap-2.5">
        <label className="flex min-w-0 flex-1 items-center gap-2.5">
          <input type="checkbox" className="size-4 accent-accent" checked={rule.enabled} onChange={(event) => patch({ enabled: event.target.checked })} />
          <span className="truncate text-sm font-medium">{rule.name}</span>
        </label>
        {badRegex && <span className="shrink-0 text-[10px] font-medium text-danger">Bad regex</span>}
        {!badRegex && missingCondition && (
          <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-400">
            Needs a condition
          </span>
        )}
        <button type="button" className="h-7 rounded-full px-2 text-xs text-muted hover:bg-surface-2 hover:text-fg" onClick={() => setOpen((value) => !value)}>
          {open ? "Close" : "Edit"}
        </button>
      </div>
      <p className="mt-0.5 truncate pl-6.5 text-[11px] text-muted">{rule.dest}</p>
      {open && (
        <div className="mt-2.5 grid gap-2">
          {missingCondition && (
            <p className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
              Add at least one extension (e.g. <code className="font-mono">pdf, docx</code>), keyword, regex, minimum size, or age so this rule knows which files to match.
            </p>
          )}
          <input aria-label="Rule name" value={rule.name} onChange={(event) => patch({ name: event.target.value })} className="h-9 rounded-lg border border-line bg-bg px-2.5 text-xs outline-none focus-visible:border-accent" />
          <input aria-label="Name contains" value={rule.contains} placeholder="Name contains (e.g. invoice)" onChange={(event) => patch({ contains: event.target.value })} className="h-9 rounded-lg border border-line bg-bg px-2.5 text-xs outline-none focus-visible:border-accent" />
          <div>
            <input
              aria-label="Regex"
              aria-invalid={!!badRegex}
              value={rule.regex}
              placeholder="Regex (optional)"
              onChange={(event) => patch({ regex: event.target.value })}
              className={"h-9 w-full rounded-lg border bg-bg px-2.5 text-xs outline-none " + (badRegex ? "border-danger" : "border-line focus-visible:border-accent")}
            />
            {badRegex && <p className="mt-1 text-[11px] text-danger">Invalid regex: {badRegex}</p>}
          </div>
          <input
            aria-label="Extensions"
            value={extsDraft}
            placeholder="Extensions, comma separated (e.g. pdf, docx, txt)"
            onChange={(event) => {
              const raw = event.target.value;
              setExtsDraft(raw);
              patch({
                exts: raw
                  .split(/[,;]+/)
                  .map((part) => part.trim().replace(/^\./, ""))
                  .filter(Boolean),
              });
            }}
            className="h-9 rounded-lg border border-line bg-bg px-2.5 text-xs outline-none focus-visible:border-accent"
          />
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-[11px] text-muted">
              Minimum MB
              <input
                aria-label="Minimum megabytes"
                type="number"
                min={0}
                step={1}
                value={rule.minMb}
                onChange={(event) => patch({ minMb: Math.max(0, Number(event.target.value) || 0) })}
                className="h-9 rounded-lg border border-line bg-bg px-2.5 text-xs text-fg outline-none"
              />
            </label>
            <label className="grid gap-1 text-[11px] text-muted">
              Older than days
              <input
                aria-label="Older than days"
                type="number"
                min={0}
                step={1}
                value={rule.olderDays}
                onChange={(event) => patch({ olderDays: Math.max(0, Number(event.target.value) || 0) })}
                className="h-9 rounded-lg border border-line bg-bg px-2.5 text-xs text-fg outline-none"
              />
            </label>
          </div>
          <div className="grid gap-1.5">
            <div className="flex gap-1.5">
              <input
                aria-label="Destination"
                value={rule.dest}
                onChange={(event) => patch({ dest: event.target.value })}
                className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-bg px-2.5 text-xs outline-none focus-visible:border-accent"
              />
              {windows && (
                <Button
                  type="button"
                  className="h-9 shrink-0 px-2.5 text-xs"
                  onClick={() => {
                    void pickFolder().then((picked) => {
                      if (picked) patch({ dest: picked });
                    });
                  }}
                >
                  Browse
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-[10px] text-muted">Structure:</span>
              {STRUCTURE_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => patch({ dest: applyFolderStructure(rule.dest, m.id) })}
                  className="h-6 rounded-full border border-line bg-bg px-2 text-[10px] text-muted hover:border-accent/60 hover:text-fg"
                >
                  {m.short}
                </button>
              ))}
            </div>
            <p className="truncate text-[10px] text-muted" title={exampleOut}>
              Example: <span className="text-fg/80">{exampleOut}</span>
            </p>
          </div>
          <label className="grid gap-1 text-[11px] text-muted">
            Action
            <select
              aria-label="Action"
              value={rule.action === "copy" ? "copy" : "move"}
              onChange={(event) => patch({ action: event.target.value === "copy" ? "copy" : "move" })}
              className="h-9 rounded-lg border border-line bg-bg px-2 text-xs text-fg"
            >
              <option value="move">Move</option>
              <option value="copy">Copy</option>
            </select>
          </label>
          <div className="flex gap-1.5">
            <button type="button" className="h-8 flex-1 rounded-full border border-line text-xs disabled:opacity-40" disabled={index === 0} onClick={() => useCanopy.getState().moveRule(rule.id, -1)}>
              Up
            </button>
            <button type="button" className="h-8 flex-1 rounded-full border border-line text-xs disabled:opacity-40" disabled={index === count - 1} onClick={() => useCanopy.getState().moveRule(rule.id, 1)}>
              Down
            </button>
            <button type="button" className="h-8 flex-1 rounded-full border border-line text-xs" onClick={() => onDuplicate(rule.id)}>
              Duplicate
            </button>
            <button type="button" className="h-8 flex-1 rounded-full border border-line text-xs text-danger" onClick={() => useCanopy.getState().removeRule(rule.id)}>
              Delete
            </button>
          </div>
        </div>
      )}
      {ruleMenu && (
        <ContextMenu
          x={ruleMenu.x}
          y={ruleMenu.y}
          onClose={() => setRuleMenu(null)}
          items={
            [
              { type: "item", label: rule.enabled ? "Disable rule" : "Enable rule", onSelect: () => patch({ enabled: !rule.enabled }) },
              { type: "item", label: open ? "Close editor" : "Edit rule", onSelect: () => setOpen((v) => !v) },
              { type: "item", label: "Remove date folder (Flat)", onSelect: () => patch({ dest: applyFolderStructure(rule.dest, "flat") }) },
              { type: "separator" },
              { type: "item", label: "Duplicate rule", onSelect: () => onDuplicate(rule.id) },
              { type: "item", label: "Move to top", disabled: index === 0, onSelect: () => useCanopy.getState().moveRuleToTop(rule.id) },
              { type: "item", label: "Move up", disabled: index === 0, onSelect: () => useCanopy.getState().moveRule(rule.id, -1) },
              { type: "item", label: "Move down", disabled: index === count - 1, onSelect: () => useCanopy.getState().moveRule(rule.id, 1) },
              { type: "separator" },
              { type: "item", label: "Delete rule", danger: true, onSelect: () => useCanopy.getState().removeRule(rule.id) },
            ] as ContextMenuItem[]
          }
        />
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
  const sorted = [...watches].sort((a, b) => b.length - a.length);
  return (
    sorted.find((watch) => {
      const prefix = watch.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
      return normalized === prefix || normalized.startsWith(`${prefix}/`);
    }) ??
    watches[0] ??
    ""
  );
}

function stage(moves: ReturnType<typeof archiveMoves>) {
  if (moves.length === 0) {
    useCanopy.setState({ status: "Nothing to move." });
    return;
  }
  useCanopy.setState({ previewMoves: moves, skippedIds: [], previewNotes: [] });
  useCanopy.getState().requestApply();
}

function DuplicatesTab({
  groups,
  keep,
  setKeep,
  setGroups,
  windows,
}: {
  groups: DupGroup[];
  keep: Record<string, string>;
  setKeep: (next: Record<string, string>) => void;
  setGroups: (next: DupGroup[]) => void;
  windows: boolean;
}) {
  const nodes = useCanopy((state) => state.nodes);
  const organizer = useCanopy((state) => state.organizer);
  const diskVersion = useCanopy((state) => state.diskVersion);
  const historyLen = organizer.history.length;

  useEffect(() => {
    setGroups([]);
    setKeep({});
  }, [diskVersion, historyLen, setGroups, setKeep]);

  async function findCopies() {
    const found = [...virtualDuplicates(nodes, organizer)];
    if (windows && organizer.diskWatches.length > 0) {
      const seenPaths = new Set<string>();
      const allPaths: string[] = [];
      for (const watch of organizer.diskWatches) {
        const scanned = await scanFolder(watch, organizer.recursive).catch((err: unknown) => {
          useCanopy.setState({ status: err instanceof Error ? err.message : "Could not read that folder." });
          return [];
        });
        for (const file of scanned) {
          const full = joinDisk(watch, file.rel);
          const key = full.replace(/\\/g, "/").toLowerCase();
          if (seenPaths.has(key)) continue;
          seenPaths.add(key);
          allPaths.push(full);
          if (allPaths.length >= 400) break;
        }
        if (allPaths.length >= 400) break;
      }
      const hashed = [];
      for (let index = 0; index < allPaths.length; index += 80) {
        hashed.push(...(await hashFiles(allPaths.slice(index, index + 80))));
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
    const nextKeep: Record<string, string> = {};
    for (const group of found) nextKeep[group.hash] = group.files[0]?.id ?? "";
    setKeep(nextKeep);
    setGroups(found);
    useCanopy.setState({ status: found.length ? `${found.length} ${found.length === 1 ? "duplicate group" : "duplicate groups"}` : "No exact copies in the watched folders." });
  }

  return (
    <section className="mt-4 grid gap-3">
      <p className="text-xs text-muted">Find exact copies (SHA-256 on Windows). Keep one file and move extras to Duplicates.</p>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs">
          Ignore smaller than
          <input
            aria-label="Duplicate minimum megabytes"
            type="number"
            min={0}
            value={organizer.duplicateMinMb}
            onChange={(event) => useCanopy.getState().patchOrganizer({ duplicateMinMb: Math.max(0, Number(event.target.value) || 0) })}
            className="h-9 w-20 rounded-lg border border-line bg-bg px-2 text-xs"
          />
          MB
        </label>
        <Button tone="solid" className="h-9 w-fit px-4 text-xs" onClick={() => void findCopies()}>
          Find copies
        </Button>
      </div>
      {groups.length === 0 && <p className="py-2 text-xs text-muted">Run a scan to list duplicate groups across watched folders.</p>}
      {groups.map((group) => (
        <div key={group.hash} className="rounded-xl border border-line p-2.5">
          <p className="text-xs text-muted">
            {formatBytes(group.size)} · {group.files.length} copies
          </p>
          {group.files.map((file) => (
            <label key={file.id} className="flex min-h-8 items-center gap-2 text-xs">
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
            className="mt-2 h-8 text-xs"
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
  );
}

function LargeFilesTab({
  largeMb,
  setLargeMb,
  windows,
}: {
  largeMb: number;
  setLargeMb: (next: number) => void;
  windows: boolean;
}) {
  const nodes = useCanopy((state) => state.nodes);
  const organizer = useCanopy((state) => state.organizer);
  const diskVersion = useCanopy((state) => state.diskVersion);
  const historyLen = organizer.history.length;
  const large = virtualLarge(nodes, organizer, largeMb);
  const [pickedLarge, setPickedLarge] = useState<string[]>([]);
  const [diskLarge, setDiskLarge] = useState<LargeFile[]>([]);
  const watches = organizer.diskWatches.join("\n");

  useEffect(() => {
    setPickedLarge([]);
  }, [diskVersion, historyLen]);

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
  }, [windows, watches, organizer.recursive, diskVersion]);

  const shown = [...large, ...diskLarge.filter((file) => file.size >= Math.max(0, largeMb) * 1024 * 1024)].sort(
    (left, right) => right.size - left.size || left.name.localeCompare(right.name),
  );

  function archiveRel(): string {
    const trimmed = organizer.archiveDir.trim().replace(/^\{watch\}[\\/]?/i, "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    return trimmed || "Archive";
  }

  return (
    <section className="mt-4 grid gap-3">
      <p className="text-xs text-muted">Move oversized files into an archive folder.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted">
          <span>Minimum size (MB)</span>
          <input
            aria-label="Large file minimum megabytes"
            type="number"
            min={0}
            value={largeMb}
            onChange={(event) => setLargeMb(Math.max(0, Number(event.target.value) || 0))}
            className="h-9 w-24 rounded-lg border border-line bg-bg px-2 text-xs text-fg"
          />
        </label>
        <label className="flex min-w-52 flex-1 flex-col gap-1 text-xs text-muted">
          <span>Archive folder</span>
          <input
            aria-label="Archive folder"
            value={organizer.archiveDir}
            onChange={(event) => useCanopy.getState().patchOrganizer({ archiveDir: event.target.value })}
            className="h-9 rounded-lg border border-line bg-bg px-2.5 text-xs text-fg outline-none focus-visible:border-accent"
          />
        </label>
        <Button
          tone="solid"
          className="h-9 w-fit shrink-0 px-4 text-xs"
          disabled={pickedLarge.length === 0}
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
          Move selected to archive
        </Button>
      </div>
      {shown.length > 0 && (
        <div className="flex items-center justify-between pt-1">
          <SelectAllCheckbox
            checked={shown.length > 0 && pickedLarge.length === shown.length}
            indeterminate={pickedLarge.length > 0 && pickedLarge.length < shown.length}
            label={`Select all (${pickedLarge.length}/${shown.length})`}
            onChange={(next) => setPickedLarge(next ? shown.map((f) => f.id) : [])}
          />
        </div>
      )}
      <ul className="divide-y divide-line/60">
        {shown.length === 0 && <li className="py-2 text-xs text-muted">No files above {largeMb} MB.</li>}
        {shown.map((file) => (
          <li key={file.id}>
            <label className="flex min-h-9 items-center gap-2 text-xs">
              <input
                type="checkbox"
                className="size-3.5 accent-accent"
                checked={pickedLarge.includes(file.id)}
                onChange={() => setPickedLarge((current) => (current.includes(file.id) ? current.filter((id) => id !== file.id) : [...current, file.id]))}
              />
              <span className="w-14 shrink-0 text-muted">{formatBytes(file.size)}</span>
              <span className="truncate">{file.name}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HistoryTab() {
  const organizer = useCanopy((state) => state.organizer);

  function downloadReport() {
    const blob = new Blob([reportText(organizer.history)], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "canopy-organizer-report.txt";
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="mt-4 grid gap-3">
      {organizer.history.length === 0 ? (
        <p className="text-xs text-muted">No runs yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {organizer.history.slice(-12).reverse().map((run) => (
            <li key={run.id} className="rounded-lg border border-line/70 bg-surface/50 p-2 text-xs">
              <span className="font-medium text-fg">{run.summary}</span>
              <span className="mt-0.5 block text-[11px] text-muted">{new Date(run.at).toLocaleString()}</span>
              <span className="mt-1 block text-[11px] text-muted">{run.lines.slice(0, 4).join(" · ")}</span>
            </li>
          ))}
        </ul>
      )}
      <Button className="h-9 w-fit px-4 text-xs" disabled={organizer.history.length === 0} onClick={downloadReport}>
        Download report
      </Button>
    </section>
  );
}
