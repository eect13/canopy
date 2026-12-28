# Canopy

Canopy is a **Windows desktop companion** built with React 19, Tailwind CSS v4, Zustand, and Tauri v2 (Rust).

- **Product page:** https://eect13.github.io/canopy/
- **Latest Windows installer:** https://github.com/eect13/canopy/releases/latest

Canopy separates your desktop into two clean layers:
1. **Desktop Board Layer (`Win+D` safe):** A persistent borderless overlay anchored directly on your real Windows desktop behind open apps, hosting **App Fences** (including optional Recycle Bin placement), **Folder Fences**, **Pinboards**, and **Tabbed Groups** with roll-up on double-click, **Peek** (float above open apps), **Privacy Mode** (blur contents for screen sharing), native Windows shell context menus (including installed third-party shell extensions), and drag-and-drop integration.
2. **Companion Manager Window:** A calm 2-pane utility app to manage:
   - **Fences:** Create, tint, collapse, tab, customize per-fence look, and connect real Windows folders (`Desktop`, `Downloads`, `Documents`, or any path).
   - **Preview Canvas:** Interactive framed preview supporting up to 4K–8K multi-monitor setups where you drag, resize, snap, and organize fences before applying to Windows.
   - **Pages & Peek:** Separate desktop pages plus quick toggles for Peek, Privacy Mode, Quick Hide, and desktop integration.
   - **Auto-Sort:** Preview-first, undoable file organizer (Rules, Duplicates, Large Files, History) with custom rule priority, folder structure controls (Flat / By Year / By Year-Month / By Extension), SHA-256 duplicate scanning, and multi-step undo — never deletes files.
   - **Appearance:** 0–100% transparency control, 5 one-click themes, dark-glass tint blending, wallpaper blur, corner radius, borders, shadows, header/title alignment, grid density, icon label sizing, accent presets, per-fence overrides, and a synced Live Preview.
   - **Profiles & Backup:** Auto-saving quick-switch Profiles across display layouts, checkpoint snapshots, and portable JSON export/import.
   - **Settings:** Start with Windows, optional Administrator mode, minimize to system tray, monitor detection, low-resource mode, global hotkeys, and workspace reset.

## 1-Click Local Web Preview

Double-click **`preview.bat`** (or run `npm run preview:local`).

It installs dependencies on first run if needed, starts the Vite dev server at `http://127.0.0.1:1420`, and opens your default browser automatically.

## Native Windows Desktop App

Requires Node.js 22+, Rust (`rustup`), and WebView2 Runtime (preinstalled on Windows 10/11).

- **Run in dev mode:** double-click **`dev-windows.bat`** (or `npm run tauri:dev`).
- **Build NSIS installer:** double-click **`build-windows.bat`** (outputs `dist-windows\Canopy_*_x64-setup.exe`).

## Development Commands

- `npm run dev` — start Vite dev server on `http://127.0.0.1:1420`
- `npm run build` — build production frontend into `dist/`
- `npm run typecheck` — run TypeScript checks (`tsc --noEmit`)
- `npm run lint` — run ESLint
- `npm test` — run Canopy unit tests (Node native test runner)
- `cd src-tauri && cargo test` — run Rust backend unit tests
