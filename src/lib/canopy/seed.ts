import { defaultRules } from "./organizer.ts";
import type { FsNode, Organizer, Page, Place, Tint } from "./types.ts";

const DAY = 86400;
const THEN = 1_760_000_000;

export const SEED_IDS = {
  downloads: "dir-downloads",
  documents: "dir-documents",
  desktop: "dir-desktop",
  shot: "file-shot",
  invoice: "file-invoice",
  notes: "file-notes",
  zip: "file-zip",
  installer: "file-installer",
  video: "file-video",
  song: "file-song",
  partial: "file-partial",
  brief: "file-brief",
  todo: "file-todo",
  draftA: "file-draft-a",
  draftB: "file-draft-b",
  page: "page-home",
  portalDownloads: "place-downloads",
  portalDocuments: "place-documents",
  portalDesktop: "place-desktop",
  shelf: "place-pinned",
  apps: "place-apps",
} as const;

function dir(id: string, name: string, parentId: string | null = null): FsNode {
  return { id, parentId, name, kind: "dir", size: 0, mtime: THEN };
}

function file(id: string, parentId: string, name: string, size: number, text?: string, mtime = THEN): FsNode {
  return { id, parentId, name, kind: "file", size, mtime, text };
}

export function seedNodes(): FsNode[] {
  return [
    dir(SEED_IDS.downloads, "Downloads"),
    dir(SEED_IDS.documents, "Documents"),
    dir(SEED_IDS.desktop, "Desktop"),
    file(SEED_IDS.shot, SEED_IDS.downloads, "vacation.png", 240_000),
    file(SEED_IDS.invoice, SEED_IDS.downloads, "invoice_1042.pdf", 88_000, "Invoice 1042"),
    file(SEED_IDS.notes, SEED_IDS.downloads, "notes.txt", 1_200, "Meeting notes left in Downloads."),
    file(SEED_IDS.draftA, SEED_IDS.downloads, "draft-a.txt", 80, "Same sentence twice."),
    file(SEED_IDS.draftB, SEED_IDS.downloads, "draft-b.txt", 80, "Same sentence twice."),
    file(SEED_IDS.zip, SEED_IDS.downloads, "archive.zip", 4_200_000),
    file(SEED_IDS.installer, SEED_IDS.downloads, "setup.exe", 12_000_000),
    file(SEED_IDS.video, SEED_IDS.downloads, "clip.mp4", 80_000_000),
    file(SEED_IDS.song, SEED_IDS.downloads, "track.mp3", 6_000_000),
    file(SEED_IDS.partial, SEED_IDS.downloads, "download.crdownload", 400, undefined, THEN),
    file(SEED_IDS.brief, SEED_IDS.documents, "briefing.txt", 2_400, "This folder fence mirrors the folder. The file stays here."),
    file(SEED_IDS.todo, SEED_IDS.desktop, "todo.txt", 400, "Collapse a fence by double-clicking its title bar."),
  ];
}

function portal(id: string, title: string, rootId: string, x: number, y: number, w: number, h: number, tint: Tint = "none"): Place {
  return {
    id,
    title,
    kind: "portal",
    displayId: "display-1",
    x,
    y,
    w,
    h,
    collapsed: false,
    view: "icons",
    sort: "name",
    tint,
    order: {},
    rootId,
    cwdId: rootId,
    items: [],
    location: title,
  };
}

export function seedPages(): Page[] {
  return [
    {
      id: SEED_IDS.page,
      name: "Home",
      places: [
        portal(SEED_IDS.portalDownloads, "Downloads", SEED_IDS.downloads, 24, 24, 340, 320),
        portal(SEED_IDS.portalDocuments, "Documents", SEED_IDS.documents, 384, 24, 280, 220, "sage"),
        portal(SEED_IDS.portalDesktop, "Desktop", SEED_IDS.desktop, 684, 24, 260, 220),
        {
          id: SEED_IDS.shelf,
          title: "Pinned",
          kind: "shelf",
          displayId: "display-1",
          x: 964,
          y: 24,
          w: 280,
          h: 220,
          collapsed: false,
          view: "list",
          sort: "name",
          tint: "clay",
          order: {},
          rootId: null,
          cwdId: null,
          items: [{ id: "pin-brief", type: "pin", nodeId: SEED_IDS.brief }],
          location: "",
        },
        {
          id: SEED_IDS.apps,
          title: "Apps",
          kind: "apps",
          displayId: "display-1",
          x: 384,
          y: 260,
          w: 340,
          h: 220,
          collapsed: false,
          view: "icons",
          sort: "custom",
          tint: "dusk",
          order: {},
          rootId: null,
          cwdId: null,
          items: [],
          location: "",
          apps: [
            { id: "app-edge", name: "Edge", target: "https://www.bing.com", glyph: "globe", color: "sky" },
            { id: "app-vscode", name: "VS Code", target: "https://code.visualstudio.com", glyph: "code", color: "sky" },
            { id: "app-term", name: "Terminal", target: "wt.exe", glyph: "terminal", color: "slate" },
            { id: "app-files", name: "Files", target: "explorer.exe", glyph: "folder", color: "amber" },
            { id: "app-calc", name: "Calculator", target: "calc.exe", glyph: "calculator", color: "emerald" },
            { id: "app-spotify", name: "Spotify", target: "https://open.spotify.com", glyph: "music", color: "emerald" },
            { id: "app-recycle-bin", name: "Recycle Bin", target: "shell:RecycleBinFolder", glyph: "sparkles", color: "slate" },
          ],
        },
      ],
    },
  ];
}

export function seedOrganizer(): Organizer {
  return {
    watchIds: [SEED_IDS.downloads],
    diskWatches: [],
    recursive: false,
    auto: false,
    excludes: "*.tmp\n*.crdownload\n*.part\n~$*",
    rules: defaultRules(),
    archiveDir: "{watch}/Archive",
    duplicateMinMb: 0,
    history: [],
  };
}

export const SAMPLE_AGE = DAY;
