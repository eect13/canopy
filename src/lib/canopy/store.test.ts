import assert from "node:assert/strict";
import test from "node:test";
import { guessAppStyle } from "./appsCatalog.ts";
import { iconGridStyle } from "./format.ts";
import { alignWithNeighbors, clampPlaceToDisplay } from "./layout.ts";
import { isRecycleBinTarget } from "./recycleBin.ts";
import { APP_PRESETS } from "./appsCatalog.ts";
import { APPEARANCE_THEMES, buildBackdropFilter, buildPanelBackground } from "./tints.ts";
import { flushPendingWriteAsync, normalizePersisted, reconcileDesktopShortcuts, useCanopy } from "./store.ts";
import { seedNodes, seedOrganizer, seedPages, SEED_IDS } from "./seed.ts";
import type { PlannedMove } from "./types.ts";

test("normalizePersisted migrates legacy grove wallpaper and lastBatch into undoStack", () => {
  const move: PlannedMove = {
    fileId: SEED_IDS.shot,
    fromParentId: SEED_IDS.downloads,
    watchId: SEED_IDS.downloads,
    toParentParts: ["Images"],
    name: "vacation.png",
    rule: "Images",
    fromPath: "Downloads/vacation.png",
    toPath: "Downloads/Images/vacation.png",
    action: "move",
    clash: false,
  };
  const migrated = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
    // Simulate legacy saved value before rename
    wallpaper: "grove" as unknown as "photo",
    lastBatch: [move],
    undoStack: [],
  });
  assert.equal(migrated.wallpaper, "photo");
  assert.equal(migrated.minimizeToTray, true);
  assert.equal(migrated.undoStack.length, 1);
  assert.equal(migrated.undoStack[0]?.[0]?.name, "vacation.png");
});

test("pinDiskItem deduplicates and renameVirtualNode updates node names safely", () => {
  useCanopy.getState().reset();
  useCanopy.getState().pinDiskItem({ path: "C:\\Docs\\Report.pdf", name: "Report.pdf", kind: "file" });
  useCanopy.getState().pinDiskItem({ path: "c:/docs/report.pdf", name: "Report.pdf", kind: "file" });
  const shelf = useCanopy.getState().pages[0]?.places.find((p) => p.kind === "shelf");
  assert.equal(shelf?.items.filter((i) => i.type === "diskPin").length, 1);

  useCanopy.getState().renameVirtualNode(SEED_IDS.notes, "meeting-notes.txt");
  const renamed = useCanopy.getState().nodes.find((n) => n.id === SEED_IDS.notes);
  assert.equal(renamed?.name, "meeting-notes.txt");
});

test("multi-step undo restores batches in reverse order", async () => {
  useCanopy.getState().reset();
  await useCanopy.getState().preview();
  const count = useCanopy.getState().previewMoves.length;
  assert.ok(count > 0);
  await useCanopy.getState().apply();
  assert.equal(useCanopy.getState().undoStack.length, 1);

  useCanopy.getState().addFile(SEED_IDS.downloads, "extra.pdf");
  await useCanopy.getState().preview();
  await useCanopy.getState().apply();
  assert.equal(useCanopy.getState().undoStack.length, 2);

  await useCanopy.getState().undo();
  assert.equal(useCanopy.getState().undoStack.length, 1);
  await useCanopy.getState().undo();
  assert.equal(useCanopy.getState().undoStack.length, 0);
});

test("appearance, privacy, and peek state updates and clamps opacity", () => {
  useCanopy.getState().reset();
  useCanopy.getState().patchAppearance({ opacity: 80, blur: "subtle", radius: "soft", headerStyle: "filled" });
  assert.equal(useCanopy.getState().appearance.opacity, 80);
  assert.equal(useCanopy.getState().appearance.blur, "subtle");
  assert.equal(useCanopy.getState().appearance.radius, "soft");

  const normalized = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
    appearance: { opacity: 200, blur: "frosted", radius: "rounded", headerStyle: "subtle", defaultTint: "sage" } as unknown as {
      opacity: number;
      blur: "frosted";
      blurPx: number;
      radius: "rounded";
      radiusPx: number;
      headerStyle: "subtle";
      defaultTint: "sage";
      customTintColor: string;
      tintStrength: number;
      borderStyle: "hairline";
      shadow: "soft";
      titleAlign: "left";
      titleSize: "normal";
      gridDensity: "balanced";
      labelSize: "md";
      labelLines: 2;
      labelShadow: boolean;
      accentColor: "lime";
      iconTheme: "windows";
      chameleon: boolean;
      chameleonIdle: number;
      liveWallpaperBlur: boolean;
    },
  });
  assert.equal(normalized.appearance.opacity, 100);
  assert.equal(normalized.appearance.defaultTint, "sage");

  useCanopy.getState().togglePrivacy();
  assert.equal(useCanopy.getState().privacyMode, true);
  useCanopy.getState().togglePeek();
  assert.equal(useCanopy.getState().peekMode, true);
  useCanopy.getState().setPeek(false);
  assert.equal(useCanopy.getState().peekMode, false);
});

test("tabbed panels support adding, switching, and removing tabs", () => {
  useCanopy.getState().reset();
  useCanopy.getState().addTabbedPlace();
  const page = useCanopy.getState().pages[0]!;
  const tabbed = page.places.find((p) => (p.tabs?.length ?? 0) >= 2);
  assert.ok(tabbed);
  const firstTab = tabbed.tabs![0]!;
  const secondTab = tabbed.tabs![1]!;

  useCanopy.getState().selectPanelTab(tabbed.id, secondTab.id);
  const switched = useCanopy.getState().pages[0]!.places.find((p) => p.id === tabbed.id)!;
  assert.equal(switched.activeTabId, secondTab.id);
  assert.equal(switched.location, secondTab.location);

  useCanopy.getState().addPanelTab(tabbed.id, "Taxes", "Downloads/Taxes");
  const added = useCanopy.getState().pages[0]!.places.find((p) => p.id === tabbed.id)!;
  assert.equal(added.tabs?.length, 3);

  useCanopy.getState().removePanelTab(tabbed.id, firstTab.id);
  const afterRemove = useCanopy.getState().pages[0]!.places.find((p) => p.id === tabbed.id)!;
  assert.equal(afterRemove.tabs?.length, 2);
});

test("snapshots save, stage restore, and delete cleanly", () => {
  useCanopy.getState().reset();
  useCanopy.getState().saveSnapshot("Before sort");
  assert.equal(useCanopy.getState().snapshots.length, 1);
  const snap = useCanopy.getState().snapshots[0]!;
  assert.equal(snap.name, "Before sort");

  useCanopy.getState().restoreSnapshot(snap.id);
  assert.equal(useCanopy.getState().confirm, "import");
  useCanopy.getState().commitImport();
  assert.equal(useCanopy.getState().confirm, null);

  useCanopy.getState().deleteSnapshot(snap.id);
  assert.equal(useCanopy.getState().snapshots.length, 0);
});

test("app fences support adding, deduping, reordering, moving across fences, and removing apps", () => {
  useCanopy.getState().reset();
  useCanopy.getState().addPlace("apps", { x: 100, y: 120 });
  const page = useCanopy.getState().pages[0]!;
  const fences = page.places.filter((p) => p.kind === "apps");
  assert.ok(fences.length >= 2);
  const first = fences[0]!;
  const second = fences[1]!;
  assert.equal(second.x, 96); // snapped to 16px grid
  assert.equal(second.y, 128); // Math.round(120 / 16) * 16 = 128

  useCanopy.getState().addAppToPlace(second.id, { name: "Discord", target: "https://discord.com/app", glyph: "message", color: "violet" });
  useCanopy.getState().addAppToPlace(second.id, { name: "discord", target: "https://discord.com/app", glyph: "message", color: "violet" });
  useCanopy.getState().addAppToPlace(second.id, { name: "Steam", target: "https://store.steampowered.com", glyph: "gamepad", color: "sky" });
  const populated = useCanopy.getState().pages[0]!.places.find((p) => p.id === second.id)!;
  assert.equal(populated.apps?.length, 2);

  const [discord, steam] = populated.apps!;
  useCanopy.getState().reorderAppsInPlace(second.id, steam!.id, discord!.id);
  const reordered = useCanopy.getState().pages[0]!.places.find((p) => p.id === second.id)!;
  assert.equal(reordered.apps?.[0]?.name, "Steam");

  useCanopy.getState().moveAppBetweenPlaces(second.id, steam!.id, first.id);
  const firstAfter = useCanopy.getState().pages[0]!.places.find((p) => p.id === first.id)!;
  const secondAfter = useCanopy.getState().pages[0]!.places.find((p) => p.id === second.id)!;
  assert.ok(firstAfter.apps?.some((a) => a.name === "Steam"));
  assert.equal(secondAfter.apps?.length, 1);

  useCanopy.getState().removeAppFromPlace(second.id, discord!.id);
  assert.equal(useCanopy.getState().pages[0]!.places.find((p) => p.id === second.id)!.apps?.length, 0);

  assert.equal(guessAppStyle("Spotify").glyph, "music");
  assert.equal(guessAppStyle("Visual Studio Code").glyph, "code");
  assert.equal(guessAppStyle("My Game Steam").glyph, "gamepad");
});

test("normalizePersisted preserves empty secondary displays and normalizes position/primary", () => {
  const migrated = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
    displays: [
      { id: "display-1", name: "Main", width: 1920, height: 1080 },
      { id: "display-2", name: "Empty Second", width: 1920, height: 1080 },
    ],
    displayId: "display-2",
  });
  assert.equal(migrated.displays.length, 2);
  assert.equal(migrated.displays[1]?.name, "Empty Second");
  assert.equal(migrated.displays[0]?.primary, true);
  assert.equal(migrated.displays[0]?.x, 0);
  assert.equal(migrated.displays[1]?.x, 1920);
  assert.equal(migrated.displayId, "display-2");
});

test("display presets and movePlaceToDisplay relocate and clamp panels safely", () => {
  useCanopy.getState().reset();
  useCanopy.getState().applyDisplayPreset("dual-side");
  assert.equal(useCanopy.getState().displays.length, 2);
  const [d1, d2] = useCanopy.getState().displays;
  assert.ok(d1 && d2);
  const firstPanel = useCanopy.getState().pages[0]!.places[0]!;

  useCanopy.getState().movePlaceToDisplay(firstPanel.id, d2.id);
  const moved = useCanopy.getState().pages[0]!.places.find((p) => p.id === firstPanel.id)!;
  assert.equal(moved.displayId, d2.id);

  // Switch back to single screen; panel from Display 2 must relocate to Display 1 safely.
  useCanopy.getState().applyDisplayPreset("single");
  assert.equal(useCanopy.getState().displays.length, 1);
  const primaryId = useCanopy.getState().displays[0]!.id;
  const relocated = useCanopy.getState().pages[0]!.places.find((p) => p.id === firstPanel.id)!;
  assert.equal(relocated.displayId, primaryId);

  const clamped = clampPlaceToDisplay({ x: 5000, y: -100, w: 300, h: 200 }, { width: 1920, height: 1080 });
  assert.ok(clamped.x <= 1920 - 300);
  assert.ok(clamped.y >= 16);
});

test("custom drawn fence bounds, mixed-tab merging, and detaching preserve contents", () => {
  useCanopy.getState().reset();
  useCanopy.getState().addPlace("apps", { x: 100, y: 100, w: 420, h: 310 });
  useCanopy.getState().addPlace("portal", { x: 540, y: 100, w: 360, h: 280 });
  const places = useCanopy.getState().pages[0]!.places;
  const appFence = places.find((p) => p.kind === "apps" && p.w >= 400)!;
  const portal = places.find((p) => p.kind === "portal" && p.x >= 500)!;
  assert.equal(appFence.w, 416); // snapped to 16px
  assert.equal(appFence.h, 304);

  useCanopy.getState().addAppToPlace(appFence.id, { name: "Notepad", target: "notepad.exe", glyph: "file", color: "amber" });
  useCanopy.getState().mergePlacesIntoTabs(appFence.id, portal.id);

  const merged = useCanopy.getState().pages[0]!.places.find((p) => p.id === portal.id)!;
  assert.ok(merged);
  assert.equal(merged.tabs?.length, 2);
  assert.equal(merged.kind, "apps");
  assert.equal(merged.apps?.[0]?.name, "Notepad");

  // Switch to the Folder tab and back to Apps tab — contents must survive.
  const folderTab = merged.tabs!.find((t) => t.kind === "portal")!;
  const appsTab = merged.tabs!.find((t) => t.kind === "apps")!;
  useCanopy.getState().selectPanelTab(merged.id, folderTab.id);
  assert.equal(useCanopy.getState().pages[0]!.places.find((p) => p.id === merged.id)!.kind, "portal");
  useCanopy.getState().selectPanelTab(merged.id, appsTab.id);
  const backToApps = useCanopy.getState().pages[0]!.places.find((p) => p.id === merged.id)!;
  assert.equal(backToApps.kind, "apps");
  assert.equal(backToApps.apps?.[0]?.name, "Notepad");

  // Detach the Apps tab back into a standalone panel.
  useCanopy.getState().detachPanelTab(merged.id, appsTab.id);
  const afterDetach = useCanopy.getState().pages[0]!.places;
  const parentAfter = afterDetach.find((p) => p.id === merged.id)!;
  const detached = afterDetach.find((p) => p.id !== merged.id && p.kind === "apps" && p.apps?.some((a) => a.name === "Notepad"));
  assert.equal(parentAfter.tabs, undefined);
  assert.ok(detached);
});

test("alignWithNeighbors snaps to neighbor edges and magnetic spacing with guides", () => {
  const result = alignWithNeighbors(
    { x: 222, y: 105, w: 300, h: 200 },
    [{ x: 0, y: 100, w: 200, h: 200 }],
    10,
    16,
  );
  // x snaps to 200 + 16 = 216 (dist 6 <= 10); y snaps to 100 (dist 5 <= 10)
  assert.equal(result.snappedX, true);
  assert.equal(result.x, 216);
  assert.equal(result.snappedY, true);
  assert.equal(result.y, 100);
  assert.equal(result.guides.length, 2);
});

test("chameleon appearance defaults/clamping, peekHotkey, and excludeFromQuickHide persist", () => {
  const normalized = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
    peekHotkey: "Ctrl+Alt+Space",
    appearance: {
      opacity: 60,
      blur: "frosted",
      blurPx: 16,
      radius: "rounded",
      radiusPx: 10,
      headerStyle: "subtle",
      defaultTint: "none",
      customTintColor: "",
      tintStrength: 24,
      borderStyle: "hairline",
      shadow: "soft",
      titleAlign: "left",
      titleSize: "normal",
      gridDensity: "balanced",
      labelSize: "md",
      labelLines: 2,
      labelShadow: true,
      accentColor: "lime",
      iconTheme: "windows",
      chameleon: true,
      chameleonIdle: 99,
      liveWallpaperBlur: false,
    },
  });
  assert.equal(normalized.appearance.chameleon, true);
  assert.equal(normalized.appearance.chameleonIdle, 80);
  assert.equal(normalized.appearance.liveWallpaperBlur, false);
  assert.equal(normalized.peekHotkey, "Ctrl+Alt+Space");

  useCanopy.getState().reset();
  const target = useCanopy.getState().pages[0]!.places[0]!;
  useCanopy.getState().updatePlace(target.id, { excludeFromQuickHide: true });
  assert.equal(useCanopy.getState().pages[0]!.places.find((p) => p.id === target.id)!.excludeFromQuickHide, true);
});

test("applyWidgetBounds maps screen coords to target display and persists fences mode flags", () => {
  const migrated = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
  });
  assert.equal(migrated.hideWindowsDesktopIcons, true);
  assert.equal(migrated.windowsBootstrapped, false);

  useCanopy.getState().reset();
  useCanopy.getState().applyDisplayPreset("dual-side");
  const d2 = useCanopy.getState().displays[1]!;
  const panel = useCanopy.getState().pages[0]!.places[0]!;

  // Drag widget onto Monitor 2 (x >= 1920)
  useCanopy.getState().applyWidgetBounds(panel.id, { x: 2040, y: 120, w: 380, h: 290 });
  const moved = useCanopy.getState().pages[0]!.places.find((p) => p.id === panel.id)!;
  assert.equal(moved.displayId, d2.id);
  assert.equal(moved.x, 120);
  assert.equal(moved.y, 120);
  assert.equal(moved.w, 380);
  assert.equal(moved.h, 290);
});

test("iconTheme defaults to windows, toggles cleanly, and display-targeted actions honor displayId", () => {
  const migrated = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
  });
  assert.equal(migrated.appearance.iconTheme, "windows");

  useCanopy.getState().reset();
  assert.equal(useCanopy.getState().appearance.iconTheme, "windows");
  useCanopy.getState().patchAppearance({ iconTheme: "canopy" });
  assert.equal(useCanopy.getState().appearance.iconTheme, "canopy");

  useCanopy.getState().applyDisplayPreset("dual-side");
  const [d1, d2] = useCanopy.getState().displays;
  assert.ok(d1 && d2);
  useCanopy.getState().setDisplay(d1.id);
  useCanopy.getState().addPlace("apps", { x: 80, y: 80 }, d2.id);
  const createdOnD2 = useCanopy.getState().pages[0]!.places.at(-1)!;
  assert.equal(createdOnD2.displayId, d2.id);

  useCanopy.getState().toggleHidden(d2.id);
  assert.ok(useCanopy.getState().hiddenDisplayIds.includes(d2.id));
  assert.ok(!useCanopy.getState().hiddenDisplayIds.includes(d1.id));

  useCanopy.getState().rollPlaces(true, d2.id);
  assert.equal(useCanopy.getState().pages[0]!.places.find((p) => p.id === createdOnD2.id)!.collapsed, true);
});

test("reconcileDesktopShortcuts adds new, prunes deleted desktop links, and preserves Start Menu/URL shortcuts", () => {
  const desktopRoot = "C:\\Users\\Test\\Desktop";
  const publicRoot = "C:\\Users\\Public\\Desktop";
  const page = seedPages()[0]!;
  const places = page.places.map((p) =>
    p.id === "place-apps"
      ? {
          ...p,
          apps: [
            { id: "a1", name: "OldApp", target: `${desktopRoot}\\OldApp.lnk`, glyph: "sparkles" as const, color: "lime" as const },
            { id: "a2", name: "KeepMe", target: `${publicRoot}\\KeepMe.lnk`, glyph: "sparkles" as const, color: "sky" as const },
            { id: "a3", name: "Web", target: "https://example.com", glyph: "globe" as const, color: "sky" as const },
            { id: "a4", name: "StartMenuApp", target: "C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Tool.lnk", glyph: "code" as const, color: "slate" as const },
          ],
        }
      : p,
  );
  const result = reconcileDesktopShortcuts(
    places,
    [
      { name: "KeepMe", path: `${publicRoot}\\KeepMe.lnk`, kind: "shortcut", isPublic: true },
      { name: "NewApp", path: `${desktopRoot}\\NewApp.lnk`, kind: "shortcut", isPublic: false },
      { name: "notes.txt", path: `${desktopRoot}\\notes.txt`, kind: "file", isPublic: false },
    ],
    [desktopRoot, publicRoot],
  );
  assert.equal(result.changed, true);
  assert.equal(result.added, 1);
  assert.equal(result.removed, 1);
  const apps = result.places.find((p) => p.id === "place-apps")!.apps!;
  assert.ok(!apps.some((a) => a.name === "OldApp"));
  assert.ok(apps.some((a) => a.name === "KeepMe"));
  assert.ok(apps.some((a) => a.name === "NewApp"));
  assert.ok(apps.some((a) => a.name === "Web"));
  assert.ok(apps.some((a) => a.name === "StartMenuApp"));
});

test("removePlace supports undoRemovePlace, movePlace clamps inside display, and recycle bin / tutorial flags persist", () => {
  const migrated = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
  });
  assert.equal(migrated.showRecycleBin, true);
  assert.equal(migrated.hideDesktopDuplicateShortcuts, false);
  assert.equal(migrated.recycleBinAt, null);
  assert.equal(migrated.hasSeenTutorial, false);

  useCanopy.getState().reset();
  const display = useCanopy.getState().displays[0]!;
  const target = useCanopy.getState().pages[0]!.places[0]!;
  const originalCount = useCanopy.getState().pages[0]!.places.length;

  // Clamps right and bottom edges inside display bounds
  useCanopy.getState().movePlace(target.id, 9999, 9999, true);
  const clamped = useCanopy.getState().pages[0]!.places.find((p) => p.id === target.id)!;
  assert.ok(clamped.x <= display.width - Math.min(target.w, 160));
  assert.ok(clamped.y <= display.height - 48);

  // Deleting a fence stores it for Undo and restores at the same slot
  useCanopy.getState().removePlace(target.id);
  assert.equal(useCanopy.getState().pages[0]!.places.length, originalCount - 1);
  assert.equal(useCanopy.getState().lastDeletedPlace?.place.id, target.id);

  useCanopy.getState().undoRemovePlace();
  assert.equal(useCanopy.getState().pages[0]!.places.length, originalCount);
  assert.equal(useCanopy.getState().pages[0]!.places[0]!.id, target.id);
  assert.equal(useCanopy.getState().lastDeletedPlace, null);
});

test("hasDismissedAutoSortGuide persists and setAllMovesSelected toggles skippedIds accurately", async () => {
  const migrated = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
  });
  assert.equal(migrated.hasDismissedAutoSortGuide, false);

  const dismissed = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
    hasDismissedAutoSortGuide: true,
  });
  assert.equal(dismissed.hasDismissedAutoSortGuide, true);

  useCanopy.getState().reset();
  assert.equal(useCanopy.getState().hasDismissedAutoSortGuide, false);
  useCanopy.getState().setAutoSortGuideDismissed(true);
  assert.equal(useCanopy.getState().hasDismissedAutoSortGuide, true);
  useCanopy.getState().setAutoSortGuideDismissed(false);
  assert.equal(useCanopy.getState().hasDismissedAutoSortGuide, false);

  await useCanopy.getState().preview();
  const selectableIds = Array.from(new Set(useCanopy.getState().previewMoves.filter((m) => !m.clash).map((m) => m.fileId)));
  assert.ok(selectableIds.length > 0);

  useCanopy.getState().setAllMovesSelected(false);
  assert.equal(useCanopy.getState().skippedIds.length, selectableIds.length);
  for (const id of selectableIds) {
    assert.ok(useCanopy.getState().skippedIds.includes(id));
  }

  useCanopy.getState().setAllMovesSelected(true);
  assert.equal(useCanopy.getState().skippedIds.length, 0);
});

test("profiles save, auto-save on switch, recover settings, rename, and delete cleanly", () => {
  useCanopy.getState().reset();
  useCanopy.getState().setIconSize("small");
  useCanopy.getState().patchAppearance({ opacity: 45 });
  useCanopy.getState().saveProfile("Compact");
  const compactId = useCanopy.getState().activeProfileId!;
  assert.ok(compactId);
  assert.equal(useCanopy.getState().profiles.length, 1);

  // Switch to a second profile with different settings
  useCanopy.getState().setIconSize("large");
  useCanopy.getState().patchAppearance({ opacity: 85 });
  useCanopy.getState().saveProfile("Presentation");
  const presId = useCanopy.getState().activeProfileId!;
  assert.equal(useCanopy.getState().profiles.length, 2);

  // Modify Presentation without saving explicitly, then switch back to Compact (must auto-save Presentation!)
  useCanopy.getState().patchAppearance({ opacity: 77 });
  useCanopy.getState().switchProfile(compactId);
  assert.equal(useCanopy.getState().activeProfileId, compactId);
  assert.equal(useCanopy.getState().iconSize, "small");
  assert.equal(useCanopy.getState().appearance.opacity, 45);

  // Switch back to Presentation — should recover opacity 77 automatically
  useCanopy.getState().switchProfile(presId);
  assert.equal(useCanopy.getState().iconSize, "large");
  assert.equal(useCanopy.getState().appearance.opacity, 77);

  // Rename and delete
  useCanopy.getState().renameProfile(presId, "Stage Mode");
  assert.equal(useCanopy.getState().profiles.find((p) => p.id === presId)?.name, "Stage Mode");
  useCanopy.getState().deleteProfile(presId);
  assert.equal(useCanopy.getState().activeProfileId, null);
  assert.equal(useCanopy.getState().profiles.length, 1);
});

test("Recycle Bin master toggle works across fence/Desktop, removal hides it, and pruneOnly avoids re-import", () => {
  useCanopy.getState().reset();
  const appsFence = useCanopy.getState().pages[0]!.places.find((p) => p.kind === "apps")!;
  assert.equal(useCanopy.getState().showRecycleBin, true);
  assert.ok(appsFence.apps?.some((a) => isRecycleBinTarget(a.target)));

  useCanopy.getState().restoreRecycleBinToDesktop(appsFence.id);
  assert.equal(useCanopy.getState().showRecycleBin, true);
  const restoredFence = useCanopy.getState().pages[0]!.places.find((p) => p.id === appsFence.id)!;
  assert.ok(!restoredFence.apps?.some((a) => isRecycleBinTarget(a.target)));

  useCanopy.getState().moveRecycleBinToFence(appsFence.id);
  assert.equal(useCanopy.getState().showRecycleBin, true);
  const updatedFence = useCanopy.getState().pages[0]!.places.find((p) => p.id === appsFence.id)!;
  assert.ok(updatedFence.apps?.some((a) => isRecycleBinTarget(a.target)));

  useCanopy.getState().setShowRecycleBin(false);
  assert.equal(useCanopy.getState().showRecycleBin, false);

  // Removing Recycle Bin from fence sets showRecycleBin false instead of spawning on Desktop
  useCanopy.getState().setShowRecycleBin(true);
  const binItem = useCanopy.getState().pages[0]!.places.find((p) => p.id === appsFence.id)!.apps!.find((a) => isRecycleBinTarget(a.target))!;
  useCanopy.getState().removeAppFromPlace(appsFence.id, binItem.id);
  assert.equal(useCanopy.getState().showRecycleBin, false);

  // hideDesktopDuplicateShortcuts defaults false and persists cleanly
  assert.equal(useCanopy.getState().hideDesktopDuplicateShortcuts, false);
  useCanopy.getState().setHideDesktopDuplicateShortcuts(true);
  assert.equal(useCanopy.getState().hideDesktopDuplicateShortcuts, true);

  // pruneOnly removes dead links without re-adding manually removed Desktop shortcuts
  const placesWithLinks = [
    {
      ...appsFence,
      apps: [
        { id: "a1", name: "Keep", target: "C:\\Users\\Me\\Desktop\\Keep.lnk", glyph: "sparkles" as const, color: "lime" as const },
        { id: "a2", name: "Deleted", target: "C:\\Users\\Me\\Desktop\\Deleted.lnk", glyph: "sparkles" as const, color: "sky" as const },
      ],
    },
  ];
  const pruned = reconcileDesktopShortcuts(
    placesWithLinks,
    [
      { name: "Keep", path: "C:\\Users\\Me\\Desktop\\Keep.lnk", kind: "shortcut", isPublic: false },
      { name: "RemovedByUser", path: "C:\\Users\\Me\\Desktop\\RemovedByUser.lnk", kind: "shortcut", isPublic: false },
    ],
    ["C:\\Users\\Me\\Desktop"],
    { pruneOnly: true },
  );
  assert.equal(pruned.added, 0);
  assert.equal(pruned.removed, 1);
  assert.deepEqual(pruned.places[0]!.apps!.map((a) => a.name), ["Keep"]);

  assert.match(iconGridStyle("small").gridTemplateColumns, /auto-fill.*72px/);
  assert.match(iconGridStyle("medium").gridTemplateColumns, /auto-fill.*92px/);
  assert.match(iconGridStyle("large").gridTemplateColumns, /auto-fill.*116px/);
});

test("4K and 8K display presets, coordinates, searchAt, and profile displaySummary work without 4000x3000 clipping", () => {
  useCanopy.getState().reset();
  useCanopy.getState().applyDisplayPreset("uhd-4k");
  assert.equal(useCanopy.getState().displays[0]?.width, 3840);
  assert.equal(useCanopy.getState().displays[0]?.height, 2160);

  const panel = useCanopy.getState().pages[0]!.places[0]!;
  useCanopy.getState().movePlace(panel.id, 3400, 1900, true);
  const moved4k = useCanopy.getState().pages[0]!.places.find((p) => p.id === panel.id)!;
  assert.ok(moved4k.x >= 3392);
  assert.ok(moved4k.y >= 1888);

  useCanopy.getState().saveProfile("4K Desk");
  const saved4k = useCanopy.getState().profiles.at(-1)!;
  assert.equal(saved4k.displaySummary, "3840×2160");

  useCanopy.getState().applyDisplayPreset("uhd-8k");
  assert.equal(useCanopy.getState().displays[0]?.width, 7680);
  assert.equal(useCanopy.getState().displays[0]?.height, 4320);

  useCanopy.getState().movePlace(panel.id, 7000, 4000, true);
  const moved8k = useCanopy.getState().pages[0]!.places.find((p) => p.id === panel.id)!;
  assert.ok(moved8k.x >= 6992);
  assert.ok(moved8k.y >= 3984);

  useCanopy.getState().setSearchAt(7000, 4000, true);
  assert.equal(useCanopy.getState().searchAt.x, 7000);
  assert.equal(useCanopy.getState().searchAt.y, 4000);
});

test("custom rules insert at top with unique names, support select-all and folder structure", async () => {
  useCanopy.getState().reset();
  const id1 = useCanopy.getState().addRule();
  const id2 = useCanopy.getState().addRule();
  assert.notEqual(id1, id2);
  const rules = useCanopy.getState().organizer.rules;
  assert.equal(rules[0]?.id, id2);
  assert.equal(rules[0]?.name, "Custom Rule 2");
  assert.equal(rules[1]?.id, id1);
  assert.equal(rules[1]?.name, "Custom Rule");
  assert.equal(rules[0]?.dest, "{watch}/Custom");

  // Global structure switch removes date folder from Images
  useCanopy.getState().applyStructureToAllRules("flat");
  const imagesRule = useCanopy.getState().organizer.rules.find((r) => r.name === "Images")!;
  assert.equal(imagesRule.dest, "{watch}/Images");

  // Select all / none rules
  useCanopy.getState().setAllRulesEnabled(false);
  assert.ok(useCanopy.getState().organizer.rules.every((r) => !r.enabled));
  useCanopy.getState().setAllRulesEnabled(true);
  assert.ok(useCanopy.getState().organizer.rules.every((r) => r.enabled));

  // Per-rule preview group selection
  await useCanopy.getState().preview();
  const docCount = useCanopy.getState().previewMoves.filter((m) => m.rule === "Documents" && !m.clash).length;
  assert.ok(docCount > 0);
  useCanopy.getState().setRuleMovesSelected("Documents", false);
  assert.equal(useCanopy.getState().skippedIds.length, docCount);
  useCanopy.getState().setRuleMovesSelected("Documents", true);
  assert.equal(useCanopy.getState().skippedIds.length, 0);
});

test("appearance supports 0% clear opacity, dark-glass tint blending, grid density, and per-fence overrides", () => {
  assert.equal(buildPanelBackground("sage", 0, 24), "transparent");
  const highOpacityTint = buildPanelBackground("sage", 95, 24);
  assert.ok(highOpacityTint.includes("linear-gradient("));
  assert.ok(highOpacityTint.includes("rgb(16 18 14 / 95%)"));

  const norm = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
  });
  assert.equal(norm.appearance.borderStyle, "hairline");
  assert.equal(norm.appearance.gridDensity, "balanced");
  assert.equal(norm.appearance.accentColor, "lime");

  useCanopy.getState().reset();
  useCanopy.getState().patchAppearance({ opacity: 0, borderStyle: "none", gridDensity: "compact", accentColor: "sky", titleAlign: "right" });
  assert.equal(useCanopy.getState().appearance.opacity, 0);
  assert.equal(useCanopy.getState().appearance.borderStyle, "none");
  assert.equal(useCanopy.getState().appearance.gridDensity, "compact");
  assert.equal(useCanopy.getState().appearance.accentColor, "sky");
  assert.equal(useCanopy.getState().appearance.titleAlign, "right");

  const normRight = normalizePersisted({
    pages: seedPages().map((page, pIdx) => ({
      ...page,
      places: page.places.map((p, i) => (pIdx === 0 && i === 0 ? { ...p, customTint: "" } : p)),
    })),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
    appearance: { ...useCanopy.getState().appearance, titleAlign: "right" },
  });
  assert.equal(normRight.appearance.titleAlign, "right");
  assert.equal(normRight.pages[0]!.places[0]!.customTint, "");
  assert.equal(normRight.pages[0]!.places[1]?.customTint, undefined);

  const target = useCanopy.getState().pages[0]!.places[0]!;
  useCanopy.getState().updatePlace(target.id, { opacity: 75, borderStyle: "accent", customTint: "#334455" });
  const updated = useCanopy.getState().pages[0]!.places.find((p) => p.id === target.id)!;
  assert.equal(updated.opacity, 75);
  assert.equal(updated.borderStyle, "accent");
  assert.equal(updated.customTint, "#334455");

  assert.match(iconGridStyle("medium", "compact").gridTemplateColumns, /78px/);
  assert.match(iconGridStyle("medium", "balanced").gridTemplateColumns, /92px/);
  assert.match(iconGridStyle("medium", "airy").gridTemplateColumns, /108px/);
});

test("blurPx, radiusPx, default tint strength, applyTintToAllPlaces, and lockLayout work cleanly", () => {
  assert.equal(buildBackdropFilter(0), "none");
  assert.equal(buildBackdropFilter(24), "blur(24px) saturate(135%)");
  assert.ok(buildPanelBackground("none", 60, 40).includes("linear-gradient("));
  assert.equal(buildPanelBackground("none", 60, 0), "rgb(16 18 14 / 60%)");

  const migrated = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
    appearance: {
      ...useCanopy.getState().appearance,
      blur: "heavy",
      radius: "pill",
      blurPx: undefined as unknown as number,
      radiusPx: undefined as unknown as number,
    },
  });
  assert.equal(migrated.appearance.blurPx, 32);
  assert.equal(migrated.appearance.radiusPx, 24);
  assert.equal(migrated.lockLayout, false);

  useCanopy.getState().reset();
  useCanopy.getState().patchAppearance({ blurPx: 30, radiusPx: 22, tintStrength: 75, defaultTint: "dusk" });
  assert.equal(useCanopy.getState().appearance.blur, "heavy");
  assert.equal(useCanopy.getState().appearance.radius, "pill");
  assert.equal(useCanopy.getState().appearance.tintStrength, 75);

  const first = useCanopy.getState().pages[0]!.places[0]!;
  useCanopy.getState().updatePlace(first.id, { tint: "clay", customTint: "#112233", blurPx: 12 });
  assert.equal(useCanopy.getState().pages[0]!.places[0]!.blurPx, 12);

  useCanopy.getState().applyTintToAllPlaces();
  for (const page of useCanopy.getState().pages) {
    for (const p of page.places) {
      assert.equal(p.tint, "dusk");
      assert.equal(p.customTint, undefined);
    }
  }

  useCanopy.getState().toggleLockLayout();
  assert.equal(useCanopy.getState().lockLayout, true);
  useCanopy.getState().setLockLayout(false);
  assert.equal(useCanopy.getState().lockLayout, false);

  const crystal = APPEARANCE_THEMES.find((t) => t.id === "crystal")!;
  assert.equal(crystal.patch.opacity, 0);
  assert.equal(crystal.patch.blurPx, 0);
  assert.equal(crystal.patch.blur, "none");
  assert.equal(useCanopy.getState().appearance.liveWallpaperBlur, true);
});

test("batchAddAppsToPlace, batchRemoveAppsFromPlace, and real Windows Tools presets work cleanly", () => {
  assert.ok(APP_PRESETS.length >= 8);
  for (const preset of APP_PRESETS) {
    assert.equal(/^https?:\/\//i.test(preset.target), false, `Expected real Windows tool, got URL: ${preset.target}`);
  }

  useCanopy.getState().reset();
  const appsFence = useCanopy.getState().pages[0]!.places.find((p) => p.kind === "apps")!;
  const initialCount = (appsFence.apps ?? []).length;

  useCanopy.getState().batchAddAppsToPlace(appsFence.id, [
    { name: "Task Manager", target: "taskmgr.exe", glyph: "settings", color: "coral" },
    { name: "Paint", target: "mspaint.exe", glyph: "sparkles", color: "coral" },
    // Duplicate of Task Manager should be ignored
    { name: "task manager", target: "TASKMGR.EXE", glyph: "settings", color: "coral" },
  ]);
  const afterAdd = useCanopy.getState().pages[0]!.places.find((p) => p.id === appsFence.id)!.apps ?? [];
  assert.equal(afterAdd.length, initialCount + 2);

  const addedIds = afterAdd
    .filter((a) => a.target === "taskmgr.exe" || a.target === "mspaint.exe")
    .map((a) => a.id);
  assert.equal(addedIds.length, 2);

  useCanopy.getState().batchRemoveAppsFromPlace(appsFence.id, addedIds);
  const afterRemove = useCanopy.getState().pages[0]!.places.find((p) => p.id === appsFence.id)!.apps ?? [];
  assert.equal(afterRemove.length, initialCount);
});

test("setPlaceSort, sortDisplayPlaces, reorderDiskEntriesInPlace, and new toggles work and normalize", () => {
  useCanopy.getState().reset();
  const state = useCanopy.getState();
  const page = state.pages[0]!;
  const appsFence = page.places.find((p) => p.kind === "apps")!;
  const displayId = appsFence.displayId;

  state.setPlaceSort(appsFence.id, "name");
  let p = useCanopy.getState().pages[0]!.places.find((x) => x.id === appsFence.id)!;
  assert.equal(p.sort, "name");
  assert.equal(p.sortDir, "asc");

  state.setPlaceSort(appsFence.id, "name");
  p = useCanopy.getState().pages[0]!.places.find((x) => x.id === appsFence.id)!;
  assert.equal(p.sort, "name");
  assert.equal(p.sortDir, "desc"); // flips on re-click

  state.setPlaceSort(appsFence.id, "size");
  p = useCanopy.getState().pages[0]!.places.find((x) => x.id === appsFence.id)!;
  assert.equal(p.sort, "size");
  assert.equal(p.sortDir, "desc");

  state.sortDisplayPlaces(displayId, "type");
  const allOnDisplay = useCanopy.getState().pages[0]!.places.filter((x) => x.displayId === displayId);
  assert.ok(allOnDisplay.every((x) => x.sort === "type" && x.sortDir === "asc"));

  state.sortDisplayPlaces(displayId, "type");
  const flipped = useCanopy.getState().pages[0]!.places.filter((x) => x.displayId === displayId);
  assert.ok(flipped.every((x) => x.sort === "type" && x.sortDir === "desc"));

  state.reorderDiskEntriesInPlace(appsFence.id, "disk:c:/desktop", ["b.txt", "a.txt"]);
  p = useCanopy.getState().pages[0]!.places.find((x) => x.id === appsFence.id)!;
  assert.equal(p.sort, "custom");
  assert.deepEqual(p.order["disk:c:/desktop"], ["b.txt", "a.txt"]);

  state.setPerformanceMode(true);
  state.setDoubleClickHide(false);
  state.setSingleClickOpen(true);
  state.setDoubleClickRollUp(false);
  state.setHoverPeekRolledUp(false);
  state.setSnapGridSize(8);
  state.setRecycleBinSortPos("last");

  const next = useCanopy.getState();
  assert.equal(next.performanceMode, true);
  assert.equal(next.doubleClickHide, false);
  assert.equal(next.singleClickOpen, true);
  assert.equal(next.doubleClickRollUp, false);
  assert.equal(next.hoverPeekRolledUp, false);
  assert.equal(next.snapGridSize, 8);
  assert.equal(next.recycleBinSortPos, "last");

  const normalized = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: seedOrganizer(),
    snapGridSize: 99 as unknown as 16,
    recycleBinSortPos: "invalid" as unknown as "first",
  });
  assert.equal(normalized.snapGridSize, 16);
  assert.equal(normalized.recycleBinSortPos, "first");
  assert.equal(normalized.doubleClickHide, true);
  assert.equal(normalized.doubleClickRollUp, true);
  assert.equal(normalized.hoverPeekRolledUp, true);
});

test("profiles and snapshots strip customWallpaper and autoApply executes with undo history", async () => {
  useCanopy.getState().reset();
  useCanopy.getState().setCustomWallpaper("data:image/png;base64,HUGEWALLPAPERDATA");
  useCanopy.getState().saveProfile("Clean Profile");
  useCanopy.getState().saveSnapshot("Clean Snapshot");

  const st = useCanopy.getState();
  const profData = JSON.parse(st.profiles.at(-1)!.data) as { customWallpaper: string };
  const snapData = JSON.parse(st.snapshots.at(-1)!.data) as { customWallpaper: string };
  assert.equal(profData.customWallpaper, "");
  assert.equal(snapData.customWallpaper, "");

  st.patchOrganizer({ auto: true, autoApply: true });
  const normalized = normalizePersisted({
    pages: seedPages(),
    nodes: seedNodes(),
    organizer: { ...seedOrganizer(), auto: true, autoApply: true },
  });
  assert.equal(normalized.organizer.autoApply, true);

  const moved = await useCanopy.getState().runAutoApply();
  assert.ok(moved > 0);
  assert.equal(useCanopy.getState().undoStack.length, 1);
  assert.match(useCanopy.getState().status, /Undo available/);
});

test("applyAppearanceTheme and resetAppearance clear per-fence look overrides across all fences", () => {
  useCanopy.getState().reset();
  const first = useCanopy.getState().pages[0]!.places[0]!;
  useCanopy.getState().updatePlace(first.id, {
    tint: "dusk",
    opacity: 90,
    blurPx: 30,
    borderStyle: "accent",
    customTint: "#334455",
  });

  useCanopy.getState().applyAppearanceTheme(
    { opacity: 0, blurPx: 0, radiusPx: 0, defaultTint: "none", customTintColor: "" },
    "Crystal Clear",
  );
  const afterTheme = useCanopy.getState().pages[0]!.places.find((p) => p.id === first.id)!;
  assert.equal(useCanopy.getState().appearance.opacity, 0);
  assert.equal(useCanopy.getState().appearance.blurPx, 0);
  assert.equal(afterTheme.tint, "none");
  assert.equal(afterTheme.opacity, undefined);
  assert.equal(afterTheme.blurPx, undefined);
  assert.equal(afterTheme.borderStyle, undefined);
  assert.equal(afterTheme.customTint, undefined);

  useCanopy.getState().updatePlace(first.id, { tint: "sage", opacity: 80, blurPx: 24 });
  useCanopy.getState().resetAppearance();
  const afterReset = useCanopy.getState().pages[0]!.places.find((p) => p.id === first.id)!;
  assert.equal(useCanopy.getState().appearance.opacity, 62);
  assert.equal(afterReset.tint, "none");
  assert.equal(afterReset.opacity, undefined);
  assert.equal(afterReset.blurPx, undefined);
});

test("flushPendingWriteAsync resolves cleanly after debounced appearance change", async () => {
  useCanopy.getState().reset();
  useCanopy.getState().patchAppearance({ opacity: 44, blurPx: 12 });
  await flushPendingWriteAsync();
  assert.equal(useCanopy.getState().appearance.opacity, 44);
  assert.equal(useCanopy.getState().appearance.blurPx, 12);
});

test("restoreSnapshot preserves profiles and snapshots, previewSummary stays isolated, and batchRemoveVirtualNodes works", async () => {
  useCanopy.getState().reset();
  useCanopy.getState().saveProfile("Keep Profile");
  useCanopy.getState().saveSnapshot("Keep Snapshot");

  const snapId = useCanopy.getState().snapshots[0]!.id;
  useCanopy.getState().saveProfile("Second Profile");
  assert.equal(useCanopy.getState().profiles.length, 2);

  useCanopy.getState().restoreSnapshot(snapId);
  useCanopy.getState().commitImport();
  assert.equal(useCanopy.getState().profiles.length, 2);
  assert.equal(useCanopy.getState().snapshots.length, 1);

  await useCanopy.getState().preview();
  const savedSummary = useCanopy.getState().previewSummary;
  assert.ok(savedSummary.includes("to move"));
  useCanopy.getState().togglePrivacy();
  assert.equal(useCanopy.getState().previewSummary, savedSummary);
  assert.notEqual(useCanopy.getState().status, savedSummary);

  useCanopy.getState().addFolder(SEED_IDS.downloads, "TempQA");
  const addedDir = useCanopy.getState().nodes.find((n) => n.name === "TempQA")!;
  useCanopy.getState().addFile(addedDir.id, "inside.txt");
  useCanopy.getState().batchRemoveVirtualNodes([addedDir.id]);
  assert.equal(useCanopy.getState().nodes.some((n) => n.id === addedDir.id), false);
  assert.equal(useCanopy.getState().nodes.some((n) => n.name === "inside.txt"), false);
});

test("normalizePersisted cleans raw Windows GDI display names", () => {
  const single = normalizePersisted({
    ...useCanopy.getState(),
    displays: [{ id: "display-1", name: "\\\\.\\DISPLAY6", width: 3072, height: 1680, x: 0, y: 0, primary: true, scale: 1.25 }],
  });
  assert.equal(single.displays[0]?.name, "Primary Display");

  const multi = normalizePersisted({
    ...useCanopy.getState(),
    displays: [
      { id: "display-1", name: "\\\\.\\DISPLAY1", width: 1920, height: 1080, x: 0, y: 0, primary: true, scale: 1 },
      { id: "display-2", name: "DISPLAY2", width: 1920, height: 1080, x: 1920, y: 0, primary: false, scale: 1 },
    ],
  });
  assert.equal(multi.displays[0]?.name, "Display 1");
  assert.equal(multi.displays[1]?.name, "Display 2");
});
