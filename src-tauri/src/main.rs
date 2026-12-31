#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod shell_menu;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};

static DISK_DIRTY: AtomicBool = AtomicBool::new(false);
static MINIMIZE_TO_TRAY: AtomicBool = AtomicBool::new(true);
static PEEK_ACTIVE: AtomicBool = AtomicBool::new(false);
static DESKTOP_ICONS_HIDDEN_BY_CANOPY: AtomicBool = AtomicBool::new(false);
static SHUTTING_DOWN: AtomicBool = AtomicBool::new(false);

#[cfg(windows)]
static BOARD_HWNDS: std::sync::OnceLock<Mutex<Vec<isize>>> = std::sync::OnceLock::new();

#[cfg(windows)]
static WIN_D_THREAD_ID: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

#[cfg(windows)]
const WM_CANOPY_REANCHOR: u32 = 0x8002; // WM_APP + 2
#[cfg(windows)]
const WM_CANOPY_SHOW_MAIN: u32 = 0x8003; // WM_APP + 3

#[cfg(windows)]
fn board_hwnds_lock() -> &'static Mutex<Vec<isize>> {
    BOARD_HWNDS.get_or_init(|| Mutex::new(Vec::new()))
}

#[cfg(windows)]
fn register_board_hwnd(hwnd: isize) {
    if hwnd == 0 {
        return;
    }
    if let Ok(mut guard) = board_hwnds_lock().lock() {
        if !guard.contains(&hwnd) {
            guard.push(hwnd);
        }
    }
}

#[cfg(windows)]
fn unregister_board_hwnd(hwnd: isize) {
    if let Ok(mut guard) = board_hwnds_lock().lock() {
        guard.retain(|&h| h != hwnd);
    }
}

#[cfg(windows)]
fn board_hwnds_snapshot() -> Vec<isize> {
    board_hwnds_lock().lock().map(|g| g.clone()).unwrap_or_default()
}

#[cfg(windows)]
static INSTANCE_MUTEX: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

#[cfg(windows)]
fn release_single_instance_mutex() {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    let raw = INSTANCE_MUTEX.swap(0, Ordering::Relaxed);
    if raw != 0 {
        unsafe {
            let _ = CloseHandle(raw as HANDLE);
        }
    }
}

#[cfg(windows)]
fn acquire_single_instance() -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS};
    use windows_sys::Win32::System::Threading::CreateMutexW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowW, PostMessageW};

    let mutex_name: Vec<u16> = "Local\\CanopyDesktopCompanionSingleInstance\0".encode_utf16().collect();
    let wake_cls: Vec<u16> = "CanopyWallpaperListener\0".encode_utf16().collect();
    let is_relaunch = std::env::args().any(|a| a == "--relaunch");
    let max_attempts = if is_relaunch { 30 } else { 1 };
    unsafe {
        for attempt in 0..max_attempts {
            let handle = CreateMutexW(std::ptr::null(), 0, mutex_name.as_ptr());
            if !handle.is_null() && GetLastError() == ERROR_ALREADY_EXISTS {
                let _ = CloseHandle(handle);
                if attempt + 1 < max_attempts {
                    std::thread::sleep(std::time::Duration::from_millis(100));
                    continue;
                }
                let wake_hwnd = FindWindowW(wake_cls.as_ptr(), std::ptr::null());
                if !wake_hwnd.is_null() {
                    let _ = PostMessageW(wake_hwnd, WM_CANOPY_SHOW_MAIN, 0, 0);
                }
                return false;
            }
            INSTANCE_MUTEX.store(handle as isize, Ordering::Relaxed);
            return true;
        }
        false
    }
}

#[cfg(not(windows))]
fn acquire_single_instance() -> bool {
    true
}

fn install_desktop_board_style(win: &tauri::WebviewWindow) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, GWL_STYLE, WS_EX_APPWINDOW,
            WS_EX_TOOLWINDOW, WS_MAXIMIZEBOX, WS_MINIMIZEBOX,
        };
        if let Ok(hwnd) = win.hwnd() {
            unsafe {
                // Remove minimize/maximize boxes so Win+D / Win+M never minimizes desktop boards
                let style = GetWindowLongPtrW(hwnd.0 as _, GWL_STYLE);
                let new_style = style & !((WS_MINIMIZEBOX | WS_MAXIMIZEBOX) as isize);
                SetWindowLongPtrW(hwnd.0 as _, GWL_STYLE, new_style);

                // Remove from Alt+Tab and Taskbar only (no WndProc subclass to avoid WebView2 deadlocks)
                let ex_style = GetWindowLongPtrW(hwnd.0 as _, GWL_EXSTYLE);
                let new_ex = (ex_style & !(WS_EX_APPWINDOW as isize)) | (WS_EX_TOOLWINDOW as isize);
                SetWindowLongPtrW(hwnd.0 as _, GWL_EXSTYLE, new_ex);
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = win;
    }
}

fn shutdown_canopy(app: &tauri::AppHandle) {
    if SHUTTING_DOWN.swap(true, Ordering::SeqCst) {
        return;
    }
    if let Some(ws) = app.try_state::<WatcherState>() {
        ws.generation.fetch_add(1, Ordering::SeqCst);
        if let Ok(mut guard) = ws.watcher.lock() {
            *guard = None;
        }
    }
    if let Some(wws) = app.try_state::<WallpaperWatcherState>() {
        if let Ok(mut guard) = wws.0.lock() {
            *guard = None;
        }
    }
    restore_desktop_icons_if_hidden();
    close_all_board_windows(app);
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.hide();
        let _ = main_win.destroy();
    }
    #[cfg(windows)]
    release_single_instance_mutex();
    std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_millis(1500));
        std::process::exit(0);
    });
    app.exit(0);
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        shutdown_canopy(&app);
    });
}

#[tauri::command]
fn hide_main_window(app: tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
}

struct WatcherState {
    watcher: Mutex<Option<RecommendedWatcher>>,
    generation: std::sync::Arc<std::sync::atomic::AtomicU64>,
}
struct WallpaperWatcherState(Mutex<Option<RecommendedWatcher>>);

#[cfg(windows)]
struct ComGuard(bool);

#[cfg(windows)]
impl ComGuard {
    fn new() -> Self {
        use windows_sys::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
        let hr = unsafe { CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32) };
        // S_OK (0) or S_FALSE (1) means COM was initialized by us and must be uninitialized on drop.
        Self(hr >= 0)
    }
}

#[cfg(windows)]
impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe {
                windows_sys::Win32::System::Com::CoUninitialize();
            }
        }
    }
}

#[cfg(windows)]
unsafe fn release_com_unknown(ptr: *mut core::ffi::c_void) {
    if ptr.is_null() {
        return;
    }
    // COM IUnknown vtable slot 2 is Release(this) -> ULONG
    let vtbl = *(ptr as *const *const *const core::ffi::c_void);
    let release_fn: extern "system" fn(*mut core::ffi::c_void) -> u32 =
        std::mem::transmute(*vtbl.add(2));
    let _ = release_fn(ptr);
}

fn workspace_file_path() -> Result<PathBuf, String> {
    let base = dirs::config_dir().ok_or_else(|| "Could not resolve AppData config directory.".to_string())?;
    let dir = base.join("Canopy");
    if !dir.exists() {
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(dir.join("workspace.json"))
}

fn load_workspace_file_at(path: &Path) -> Result<Option<String>, String> {
    let bak = path.with_extension("json.bak");
    for candidate in [path, bak.as_path()] {
        if !candidate.is_file() {
            continue;
        }
        if let Ok(raw) = std::fs::read_to_string(candidate) {
            if serde_json::from_str::<serde_json::Value>(&raw).is_ok() {
                return Ok(Some(raw));
            }
        }
    }
    Ok(None)
}

fn save_workspace_file_at(path: &Path, data: &str) -> Result<(), String> {
    serde_json::from_str::<serde_json::Value>(data)
        .map_err(|e| format!("Invalid workspace JSON: {e}"))?;
    if let Some(parent) = path.parent() {
        if !parent.exists() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    let tmp = path.with_extension("json.tmp");
    let bak = path.with_extension("json.bak");
    std::fs::write(&tmp, data.as_bytes()).map_err(|e| e.to_string())?;
    if path.is_file() {
        let _ = std::fs::copy(path, &bak);
    }
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH};
        let from_w: Vec<u16> = OsStr::new(&tmp).encode_wide().chain(std::iter::once(0)).collect();
        let to_w: Vec<u16> = OsStr::new(path).encode_wide().chain(std::iter::once(0)).collect();
        let ok = unsafe { MoveFileExW(from_w.as_ptr(), to_w.as_ptr(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) };
        if ok == 0 {
            let err = std::io::Error::last_os_error();
            let _ = std::fs::remove_file(&tmp);
            return Err(format!("Could not commit workspace file: {err}"));
        }
    }
    #[cfg(not(windows))]
    {
        std::fs::rename(&tmp, path).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            e.to_string()
        })?;
    }
    Ok(())
}

static WORKSPACE_IO_LOCK: Mutex<()> = Mutex::new(());

#[tauri::command]
async fn load_workspace_file() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let _guard = WORKSPACE_IO_LOCK
            .lock()
            .map_err(|_| "Workspace I/O lock poisoned.".to_string())?;
        let path = workspace_file_path()?;
        load_workspace_file_at(&path)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_workspace_file(data: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = WORKSPACE_IO_LOCK
            .lock()
            .map_err(|_| "Workspace I/O lock poisoned.".to_string())?;
        let path = workspace_file_path()?;
        save_workspace_file_at(&path, &data)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(windows)]
static WALLPAPER_APP_HANDLE: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

#[cfg(windows)]
static LAST_WALLPAPER_EMIT_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
const MAX_ICON_CACHE_ENTRIES: usize = 500;
const MAX_STAT_BATCH: usize = 400;

fn insert_icon_cache(map: &mut HashMap<String, String>, key: String, val: String) {
    if map.len() >= MAX_ICON_CACHE_ENTRIES && !map.contains_key(&key) {
        let drop_count = MAX_ICON_CACHE_ENTRIES / 4;
        let to_remove: Vec<String> = map.keys().take(drop_count).cloned().collect();
        for k in to_remove {
            map.remove(&k);
        }
    }
    map.insert(key, val);
}

#[derive(Serialize)]
struct EntryStat {
    size: u64,
    mtime: u64,
    kind: String,
}

fn stat_entries_sync(paths: Vec<String>) -> HashMap<String, EntryStat> {
    let mut out = HashMap::new();
    for raw in paths.into_iter().take(MAX_STAT_BATCH) {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let lower = trimmed.to_lowercase();
        if lower.starts_with("http://")
            || lower.starts_with("https://")
            || lower.starts_with("ms-settings:")
            || lower.starts_with("ms-screenclip:")
            || lower.starts_with("shell:")
        {
            continue;
        }
        let resolved = resolve_windows_launch_target(trimmed);
        let path = Path::new(&resolved);
        let meta = match std::fs::metadata(path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let is_dir = meta.is_dir();
        let key = trimmed.replace('\\', "/").trim_end_matches('/').to_lowercase();
        out.insert(
            key,
            EntryStat {
                size: if is_dir { 0 } else { meta.len() },
                mtime,
                kind: if is_dir { "dir" } else { "file" }.into(),
            },
        );
    }
    out
}

#[tauri::command]
async fn stat_entries(paths: Vec<String>) -> Result<HashMap<String, EntryStat>, String> {
    tauri::async_runtime::spawn_blocking(move || stat_entries_sync(paths))
        .await
        .map_err(|e| e.to_string())
}

struct IconCacheState(Mutex<HashMap<String, String>>);

struct HotkeyState {
    desired: Mutex<String>,
    #[cfg(windows)]
    thread_id: std::sync::atomic::AtomicU32,
}

fn parse_hotkey(spec: &str) -> Option<(u32, u32)> {
    // Win32 modifiers: MOD_ALT = 0x0001, MOD_CONTROL = 0x0002, MOD_SHIFT = 0x0004, MOD_NOREPEAT = 0x4000, VK_SPACE = 0x20
    match spec.trim() {
        "Alt+Shift+Space" => Some((0x0001 | 0x0004 | 0x4000, 0x20)),
        "Ctrl+Alt+Space" => Some((0x0002 | 0x0001 | 0x4000, 0x20)),
        "Alt+Space" => Some((0x0001 | 0x4000, 0x20)),
        _ => None,
    }
}

#[cfg(windows)]
const WM_CANOPY_HOTKEY_UPDATE: u32 = 0x8001; // WM_APP + 1

#[cfg(windows)]
fn start_hotkey_thread(app: tauri::AppHandle) {
    let app_clone = app.clone();
    std::thread::spawn(move || {
        use windows_sys::Win32::System::Threading::GetCurrentThreadId;
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey};
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetMessageW, PeekMessageW, MSG, PM_NOREMOVE, WM_HOTKEY,
        };

        unsafe {
            let mut msg: MSG = std::mem::zeroed();
            PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);
            let tid = GetCurrentThreadId();
            let state = app_clone.state::<HotkeyState>();
            state.thread_id.store(tid, Ordering::Relaxed);

            let apply_desired = |registered: &mut bool| {
                if *registered {
                    let _ = UnregisterHotKey(std::ptr::null_mut(), 1);
                    *registered = false;
                }
                let desired = state.desired.lock().map(|g| g.clone()).unwrap_or_default();
                if let Some((mods, vk)) = parse_hotkey(&desired) {
                    if RegisterHotKey(std::ptr::null_mut(), 1, mods, vk) != 0 {
                        *registered = true;
                    }
                }
            };

            let mut registered = false;
            apply_desired(&mut registered);

            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_HOTKEY && msg.wParam == 1 {
                    let _ = app_clone.emit_to("main", "canopy:peek", ());
                } else if msg.message == WM_CANOPY_HOTKEY_UPDATE {
                    apply_desired(&mut registered);
                }
            }

            if registered {
                let _ = UnregisterHotKey(std::ptr::null_mut(), 1);
            }
        }
    });
}

#[tauri::command]
fn set_peek_hotkey(
    state: tauri::State<'_, HotkeyState>,
    hotkey: String,
) -> Result<String, String> {
    let trimmed = hotkey.trim();
    let label = if trimmed == "Off" {
        "Off".to_string()
    } else if parse_hotkey(trimmed).is_some() {
        trimmed.to_string()
    } else {
        return Err("Unsupported Peek hotkey preset.".into());
    };
    if let Ok(mut guard) = state.desired.lock() {
        *guard = label.clone();
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::PostThreadMessageW;
        let tid = state.thread_id.load(Ordering::Relaxed);
        if tid != 0 {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_CANOPY_HOTKEY_UPDATE, 0, 0);
            }
        }
        if label == "Off" {
            Ok("Global Peek hotkey disabled.".into())
        } else {
            Ok(format!("Global Peek hotkey set to {label}."))
        }
    }
    #[cfg(not(windows))]
    {
        Ok(format!("Saved Peek hotkey: {label}."))
    }
}

#[derive(Serialize)]
struct DiskEntry {
    name: String,
    kind: String,
    size: u64,
    mtime: u64,
}

#[derive(Serialize)]
struct WindowsFolders {
    desktop: String,
    downloads: String,
    documents: String,
}

#[derive(Serialize)]
struct MonitorInfo {
    name: String,
    width: u32,
    height: u32,
    x: i32,
    y: i32,
    primary: bool,
    scale: f64,
}

#[derive(Serialize, Clone)]
struct OsDropPayload {
    paths: Vec<String>,
    x: f64,
    y: f64,
}

#[derive(Serialize, Clone)]
struct InstalledApp {
    name: String,
    target: String,
    category: String,
}

#[derive(Serialize, Clone)]
struct DesktopEntry {
    name: String,
    path: String,
    kind: String,
    #[serde(rename = "isPublic")]
    is_public: bool,
}

#[cfg(any(windows, test))]
fn rgba_from_bgra_and_mask(bgra: &[u8], width: u32, height: u32, mask_bits: Option<&[u8]>) -> Vec<u8> {
    let pixel_count = (width as usize).saturating_mul(height as usize);
    let has_alpha = bgra.chunks_exact(4).take(pixel_count).any(|px| px[3] != 0);
    let mut rgba = Vec::with_capacity(pixel_count * 4);
    let row_bytes_mask = (((width + 31) / 32) * 4) as usize;
    for y in 0..height as usize {
        for x in 0..width as usize {
            let idx = (y * width as usize + x) * 4;
            if idx + 3 >= bgra.len() {
                rgba.extend_from_slice(&[0, 0, 0, 0]);
                continue;
            }
            let b = bgra[idx];
            let g = bgra[idx + 1];
            let r = bgra[idx + 2];
            let a = if has_alpha {
                bgra[idx + 3]
            } else if let Some(mask) = mask_bits {
                let byte_idx = y * row_bytes_mask + (x / 8);
                let bit = 0x80u8 >> (x % 8);
                if byte_idx < mask.len() && (mask[byte_idx] & bit) != 0 {
                    0
                } else {
                    255
                }
            } else {
                255
            };
            rgba.extend_from_slice(&[r, g, b, a]);
        }
    }
    rgba
}

#[cfg(any(windows, test))]
fn encode_rgba_png_data_url(rgba: &[u8], width: u32, height: u32) -> Result<String, String> {
    use base64::Engine;
    let mut png_bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png_bytes, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(rgba).map_err(|e| e.to_string())?;
    }
    let b64 = base64::engine::general_purpose::STANDARD.encode(png_bytes);
    Ok(format!("data:image/png;base64,{b64}"))
}

#[cfg(any(windows, test))]
fn rgba_has_visible_pixel(rgba: &[u8]) -> bool {
    rgba.chunks_exact(4).any(|px| px[3] > 0)
}

#[cfg(any(windows, test))]
fn resolve_windows_icon_path(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\\') || trimmed.contains('/') {
        return trimmed.to_string();
    }
    if !trimmed.to_lowercase().ends_with(".exe") {
        return trimmed.to_string();
    }
    let mut candidates = Vec::new();
    // Prefer WindowsApps MSIX aliases on Windows 11 before WINDIR fallbacks (matches resolve_windows_launch_target).
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        candidates.push(PathBuf::from(local_app).join("Microsoft").join("WindowsApps").join(trimmed));
    }
    if let Ok(windir) = std::env::var("WINDIR") {
        candidates.push(PathBuf::from(&windir).join(trimmed));
        candidates.push(PathBuf::from(&windir).join("System32").join(trimmed));
    }
    for cand in candidates {
        if cand.exists() {
            return cand.display().to_string();
        }
    }
    trimmed.to_string()
}

#[cfg(any(windows, test))]
fn jumbo_icon_has_full_canvas(rgba: &[u8], width: u32, height: u32) -> bool {
    if width < 96 || height < 96 {
        return true;
    }
    for y in 0..height {
        for x in 0..width {
            if x < 56 && y < 56 {
                continue;
            }
            let idx = ((y * width + x) * 4 + 3) as usize;
            if idx < rgba.len() && rgba[idx] > 12 {
                return true;
            }
        }
    }
    false
}

#[cfg(windows)]
unsafe fn hicon_to_rgba(hicon: windows_sys::Win32::UI::WindowsAndMessaging::HICON) -> Option<(Vec<u8>, u32, u32)> {
    use windows_sys::Win32::Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetIconInfo, ICONINFO};

    let mut icon_info: ICONINFO = std::mem::zeroed();
    if GetIconInfo(hicon, &mut icon_info) == 0 {
        return None;
    }
    let target_bmp = if !icon_info.hbmColor.is_null() {
        icon_info.hbmColor
    } else {
        icon_info.hbmMask
    };
    let mut bmp: BITMAP = std::mem::zeroed();
    if target_bmp.is_null()
        || GetObjectW(
            target_bmp as _,
            std::mem::size_of::<BITMAP>() as i32,
            &mut bmp as *mut _ as _,
        ) == 0
    {
        if !icon_info.hbmColor.is_null() {
            let _ = DeleteObject(icon_info.hbmColor as _);
        }
        if !icon_info.hbmMask.is_null() {
            let _ = DeleteObject(icon_info.hbmMask as _);
        }
        return None;
    }
    let width = bmp.bmWidth.max(1) as u32;
    let height = bmp.bmHeight.abs().max(1) as u32;
    let hdc = GetDC(std::ptr::null_mut());
    if hdc.is_null() {
        if !icon_info.hbmColor.is_null() {
            let _ = DeleteObject(icon_info.hbmColor as _);
        }
        if !icon_info.hbmMask.is_null() {
            let _ = DeleteObject(icon_info.hbmMask as _);
        }
        return None;
    }

    let mut bi: BITMAPINFO = std::mem::zeroed();
    bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
    bi.bmiHeader.biWidth = width as i32;
    bi.bmiHeader.biHeight = -(height as i32);
    bi.bmiHeader.biPlanes = 1;
    bi.bmiHeader.biBitCount = 32;
    bi.bmiHeader.biCompression = BI_RGB;

    let mut bgra = vec![0u8; (width * height * 4) as usize];
    let got_color = if !icon_info.hbmColor.is_null() {
        GetDIBits(
            hdc,
            icon_info.hbmColor,
            0,
            height,
            bgra.as_mut_ptr() as _,
            &mut bi,
            DIB_RGB_COLORS,
        ) != 0
    } else {
        false
    };

    let mut mask_bits: Option<Vec<u8>> = None;
    if !icon_info.hbmMask.is_null() && bgra.chunks_exact(4).all(|px| px[3] == 0) {
        let row_bytes = (((width + 31) / 32) * 4) as usize;
        let mut mask_buf = vec![0u8; row_bytes * height as usize];
        let mut mbi: BITMAPINFO = std::mem::zeroed();
        mbi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        mbi.bmiHeader.biWidth = width as i32;
        mbi.bmiHeader.biHeight = -(height as i32);
        mbi.bmiHeader.biPlanes = 1;
        mbi.bmiHeader.biBitCount = 1;
        mbi.bmiHeader.biCompression = BI_RGB;
        if GetDIBits(
            hdc,
            icon_info.hbmMask,
            0,
            height,
            mask_buf.as_mut_ptr() as _,
            &mut mbi,
            DIB_RGB_COLORS,
        ) != 0
        {
            mask_bits = Some(mask_buf);
        }
    }

    let _ = ReleaseDC(std::ptr::null_mut(), hdc);
    if !icon_info.hbmColor.is_null() {
        let _ = DeleteObject(icon_info.hbmColor as _);
    }
    if !icon_info.hbmMask.is_null() {
        let _ = DeleteObject(icon_info.hbmMask as _);
    }
    if !got_color {
        return None;
    }
    Some((rgba_from_bgra_and_mask(&bgra, width, height, mask_bits.as_deref()), width, height))
}

#[cfg(windows)]
unsafe fn hbitmap_to_rgba(hbmp: windows_sys::Win32::Graphics::Gdi::HBITMAP) -> Option<(Vec<u8>, u32, u32)> {
    use windows_sys::Win32::Graphics::Gdi::{
        GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS,
    };
    if hbmp.is_null() {
        return None;
    }
    let mut bmp: BITMAP = std::mem::zeroed();
    if GetObjectW(hbmp as _, std::mem::size_of::<BITMAP>() as i32, &mut bmp as *mut _ as _) == 0 {
        return None;
    }
    let width = bmp.bmWidth.max(1) as u32;
    let height = bmp.bmHeight.abs().max(1) as u32;
    let hdc = GetDC(std::ptr::null_mut());
    if hdc.is_null() {
        return None;
    }
    let mut bi: BITMAPINFO = std::mem::zeroed();
    bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
    bi.bmiHeader.biWidth = width as i32;
    bi.bmiHeader.biHeight = -(height as i32);
    bi.bmiHeader.biPlanes = 1;
    bi.bmiHeader.biBitCount = 32;
    bi.bmiHeader.biCompression = BI_RGB;
    let mut bgra = vec![0u8; (width * height * 4) as usize];
    let ok = GetDIBits(hdc, hbmp, 0, height, bgra.as_mut_ptr() as _, &mut bi, DIB_RGB_COLORS) != 0;
    let _ = ReleaseDC(std::ptr::null_mut(), hdc);
    if !ok {
        return None;
    }
    Some((rgba_from_bgra_and_mask(&bgra, width, height, None), width, height))
}

#[cfg(windows)]
fn extract_shell_item_icon_data_url(path: &str) -> Option<String> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::DeleteObject;
    use windows::Win32::UI::Shell::{
        IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY,
    };

    let hpath = HSTRING::from(path);
    unsafe {
        let factory: IShellItemImageFactory =
            SHCreateItemFromParsingName(&hpath, None).ok()?;
        let hbmp = factory
            .GetImage(SIZE { cx: 128, cy: 128 }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK)
            .ok()?;
        let parsed = hbitmap_to_rgba(hbmp.0 as _);
        let _ = DeleteObject(hbmp.into());
        let (rgba, w, h) = parsed?;
        if !rgba_has_visible_pixel(&rgba) {
            return None;
        }
        encode_rgba_png_data_url(&rgba, w, h).ok()
    }
}

#[cfg(windows)]
fn extract_windows_icon_data_url(path: &str) -> Option<String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::core::GUID;
    use windows_sys::Win32::UI::Controls::{ImageList_GetIcon, ILD_TRANSPARENT};
    use windows_sys::Win32::UI::Shell::{
        SHGetFileInfoW, SHGetImageList, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON,
        SHGFI_SYSICONINDEX, SHGFI_USEFILEATTRIBUTES, SHIL_EXTRALARGE, SHIL_JUMBO,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::DestroyIcon;

    // IID_IImageList: {46EB5926-582E-4017-9FDF-E8998DAA0950}
    const IID_IIMAGE_LIST: GUID = GUID {
        data1: 0x46EB5926,
        data2: 0x582E,
        data3: 0x4017,
        data4: [0x9F, 0xDF, 0xE8, 0x99, 0x8D, 0xAA, 0x09, 0x50],
    };

    const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x10;
    const FILE_ATTRIBUTE_NORMAL: u32 = 0x80;

    let resolved = resolve_windows_icon_path(path);
    let trimmed = resolved.trim();
    if trimmed.is_empty() {
        return None;
    }
    let wide: Vec<u16> = OsStr::new(trimmed).encode_wide().chain(std::iter::once(0)).collect();
    let p = Path::new(trimmed);
    let exists = p.exists();
    // 0. Prefer IShellItemImageFactory (what Explorer uses) so Win11 MSIX/UWP/Electron shortcuts render crisp real icons.
    if exists {
        if let Some(url) = extract_shell_item_icon_data_url(trimmed) {
            return Some(url);
        }
    }
    let file_attrs = if exists {
        0
    } else if p.extension().is_none() {
        FILE_ATTRIBUTE_DIRECTORY
    } else {
        FILE_ATTRIBUTE_NORMAL
    };
    unsafe {
        // 1. Try high-DPI shell image lists (SHIL_JUMBO 256x256 -> SHIL_EXTRALARGE 48x48)
        let mut shfi: SHFILEINFOW = std::mem::zeroed();
        let idx_flags = if exists {
            SHGFI_SYSICONINDEX
        } else {
            SHGFI_SYSICONINDEX | SHGFI_USEFILEATTRIBUTES
        };
        if SHGetFileInfoW(wide.as_ptr(), file_attrs, &mut shfi, std::mem::size_of::<SHFILEINFOW>() as u32, idx_flags) != 0 {
            let mut himl: *mut core::ffi::c_void = std::ptr::null_mut();
            if SHGetImageList(SHIL_JUMBO as i32, &IID_IIMAGE_LIST, &mut himl) == 0 && !himl.is_null() {
                let hicon = ImageList_GetIcon(himl as _, shfi.iIcon, ILD_TRANSPARENT);
                release_com_unknown(himl);
                if !hicon.is_null() {
                    let parsed = hicon_to_rgba(hicon);
                    let _ = DestroyIcon(hicon);
                    if let Some((rgba, w, h)) = parsed {
                        if rgba_has_visible_pixel(&rgba) && jumbo_icon_has_full_canvas(&rgba, w, h) {
                            return encode_rgba_png_data_url(&rgba, w, h).ok();
                        }
                    }
                }
            }
            let mut himl_xl: *mut core::ffi::c_void = std::ptr::null_mut();
            if SHGetImageList(SHIL_EXTRALARGE as i32, &IID_IIMAGE_LIST, &mut himl_xl) == 0 && !himl_xl.is_null() {
                let hicon = ImageList_GetIcon(himl_xl as _, shfi.iIcon, ILD_TRANSPARENT);
                release_com_unknown(himl_xl);
                if !hicon.is_null() {
                    let parsed = hicon_to_rgba(hicon);
                    let _ = DestroyIcon(hicon);
                    if let Some((rgba, w, h)) = parsed {
                        if rgba_has_visible_pixel(&rgba) {
                            return encode_rgba_png_data_url(&rgba, w, h).ok();
                        }
                    }
                }
            }
        }

        // 2. Fallback to standard SHGFI_LARGEICON
        let mut shfi_fb: SHFILEINFOW = std::mem::zeroed();
        let flags = if exists {
            SHGFI_ICON | SHGFI_LARGEICON
        } else {
            SHGFI_ICON | SHGFI_LARGEICON | SHGFI_USEFILEATTRIBUTES
        };
        let ok = SHGetFileInfoW(wide.as_ptr(), file_attrs, &mut shfi_fb, std::mem::size_of::<SHFILEINFOW>() as u32, flags);
        if ok == 0 || shfi_fb.hIcon.is_null() {
            return None;
        }
        let parsed = hicon_to_rgba(shfi_fb.hIcon);
        let _ = DestroyIcon(shfi_fb.hIcon);
        let (rgba, w, h) = parsed?;
        if !rgba_has_visible_pixel(&rgba) {
            return None;
        }
        encode_rgba_png_data_url(&rgba, w, h).ok()
    }
}

#[tauri::command]
async fn get_file_icons(
    app: tauri::AppHandle,
    paths: Vec<String>,
) -> Result<HashMap<String, String>, String> {
    let mut results = HashMap::new();
    let mut missing = Vec::new();
    {
        let cache = app.state::<IconCacheState>();
        if let Ok(guard) = cache.0.lock() {
            for raw in paths.into_iter().take(120) {
                let key = raw.trim().to_string();
                if key.is_empty() {
                    continue;
                }
                if let Some(hit) = guard.get(&key) {
                    results.insert(key, hit.clone());
                } else {
                    missing.push(key);
                }
            }
        };
    }
    if missing.is_empty() {
        return Ok(results);
    }

    #[cfg(windows)]
    let extracted: Vec<(String, Option<String>)> = tauri::async_runtime::spawn_blocking(move || {
        let _com = ComGuard::new();
        missing
            .into_iter()
            .map(|p| {
                let icon = extract_windows_icon_data_url(&p);
                (p, icon)
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())?;

    #[cfg(not(windows))]
    let extracted: Vec<(String, Option<String>)> = missing.into_iter().map(|p| (p, None)).collect();

    let cache = app.state::<IconCacheState>();
    if let Ok(mut guard) = cache.0.lock() {
        for (k, maybe_url) in extracted {
            if let Some(url) = maybe_url {
                insert_icon_cache(&mut guard, k.clone(), url.clone());
                results.insert(k, url);
            }
        }
    }
    Ok(results)
}

fn scan_desktop_dir(root: &Path, is_public: bool, out: &mut Vec<DesktopEntry>, seen: &mut HashSet<String>) {
    let entries = match std::fs::read_dir(root) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let file_name = match path.file_name().and_then(|s| s.to_str()) {
            Some(s) if !s.trim().is_empty() => s.trim().to_string(),
            _ => continue,
        };
        let lower = file_name.to_lowercase();
        if lower == "desktop.ini" || lower == "canopy.lnk" {
            continue;
        }
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
            .unwrap_or_default();
        let (kind, display_name) = if meta.is_dir() {
            ("dir", file_name.clone())
        } else if ext == "lnk" || ext == "url" {
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| file_name.clone());
            ("shortcut", stem)
        } else {
            ("file", file_name.clone())
        };
        let dedup_key = format!("{}:{}", kind, display_name.to_lowercase());
        if !seen.insert(dedup_key) {
            continue;
        }
        out.push(DesktopEntry {
            name: display_name,
            path: path.display().to_string(),
            kind: kind.to_string(),
            is_public,
        });
    }
}

#[tauri::command]
async fn list_desktop_entries() -> Result<Vec<DesktopEntry>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        #[cfg(windows)]
        {
            if let Some(desktop) = dirs::desktop_dir() {
                scan_desktop_dir(&desktop, false, &mut out, &mut seen);
            }
            let public_desktop = PathBuf::from(r"C:\Users\Public\Desktop");
            if public_desktop.is_dir() {
                scan_desktop_dir(&public_desktop, true, &mut out, &mut seen);
            }
        }
        out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(windows)]
fn find_desktop_listview_hwnd() -> *mut core::ffi::c_void {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowExW, FindWindowW};
    unsafe {
        let progman_cls: Vec<u16> = "Progman\0".encode_utf16().collect();
        let worker_cls: Vec<u16> = "WorkerW\0".encode_utf16().collect();
        let defview_cls: Vec<u16> = "SHELLDLL_DefView\0".encode_utf16().collect();
        let listview_cls: Vec<u16> = "SysListView32\0".encode_utf16().collect();

        let progman = FindWindowW(progman_cls.as_ptr(), std::ptr::null());
        let mut defview: HWND = if !progman.is_null() {
            FindWindowExW(progman, std::ptr::null_mut(), defview_cls.as_ptr(), std::ptr::null())
        } else {
            std::ptr::null_mut()
        };
        if defview.is_null() {
            let mut worker: HWND = std::ptr::null_mut();
            loop {
                worker = FindWindowExW(std::ptr::null_mut(), worker, worker_cls.as_ptr(), std::ptr::null());
                if worker.is_null() {
                    break;
                }
                let found = FindWindowExW(worker, std::ptr::null_mut(), defview_cls.as_ptr(), std::ptr::null());
                if !found.is_null() {
                    defview = found;
                    break;
                }
            }
        }
        if defview.is_null() {
            return std::ptr::null_mut();
        }
        FindWindowExW(defview, std::ptr::null_mut(), listview_cls.as_ptr(), std::ptr::null()) as _
    }
}

fn apply_desktop_icons_visibility(hidden: bool) -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE, SW_SHOW};
        let hwnd = find_desktop_listview_hwnd();
        if !hwnd.is_null() {
            unsafe {
                let _ = ShowWindow(hwnd as _, if hidden { SW_HIDE } else { SW_SHOW });
            }
            DESKTOP_ICONS_HIDDEN_BY_CANOPY.store(hidden, Ordering::Relaxed);
            return true;
        }
        false
    }
    #[cfg(not(windows))]
    {
        let _ = hidden;
        false
    }
}

fn restore_desktop_icons_if_hidden() {
    if DESKTOP_ICONS_HIDDEN_BY_CANOPY.load(Ordering::Relaxed) {
        let _ = apply_desktop_icons_visibility(false);
    }
}

#[tauri::command]
fn set_windows_desktop_icons_hidden(hidden: bool) -> bool {
    apply_desktop_icons_visibility(hidden)
}

#[tauri::command]
fn windows_desktop_icons_hidden() -> bool {
    DESKTOP_ICONS_HIDDEN_BY_CANOPY.load(Ordering::Relaxed)
}

#[tauri::command]
fn open_main_window(app: tauri::AppHandle) {
    show_main_window(&app);
}

fn is_allowed_windows_app_target(target: &str) -> bool {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_lowercase();
    let allowed_util = matches!(
        lower.as_str(),
        "calc.exe"
            | "notepad.exe"
            | "explorer.exe"
            | "wt.exe"
            | "mspaint.exe"
            | "cmd.exe"
            | "powershell.exe"
            | "taskmgr.exe"
            | "control.exe"
            | "snippingtool.exe"
            | "regedit.exe"
            | "msinfo32.exe"
    );
    let allowed_scheme = lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("ms-settings:")
        || lower.starts_with("ms-screenclip:")
        || lower.starts_with("shell:");
    allowed_util || allowed_scheme || Path::new(trimmed).exists()
}

fn resolve_windows_launch_target(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\\') || trimmed.contains('/') {
        return trimmed.to_string();
    }
    let lower = trimmed.to_lowercase();
    if lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("ms-settings:")
        || lower.starts_with("ms-screenclip:")
        || lower.starts_with("shell:")
    {
        return trimmed.to_string();
    }
    if !lower.ends_with(".exe") {
        return trimmed.to_string();
    }
    let mut candidates = Vec::new();
    // Prefer WindowsApps MSIX aliases on Windows 11 (wt.exe, mspaint.exe, SnippingTool.exe, notepad.exe).
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        candidates.push(PathBuf::from(local_app).join("Microsoft").join("WindowsApps").join(trimmed));
    }
    if let Ok(windir) = std::env::var("WINDIR") {
        candidates.push(PathBuf::from(&windir).join(trimmed));
        candidates.push(PathBuf::from(&windir).join("System32").join(trimmed));
        candidates.push(
            PathBuf::from(&windir)
                .join("System32")
                .join("WindowsPowerShell")
                .join("v1.0")
                .join(trimmed),
        );
    }
    for cand in candidates {
        if cand.exists() {
            return cand.display().to_string();
        }
    }
    // Cross-version fallbacks (e.g., Windows 10 without Windows Terminal or legacy Snipping Tool).
    if lower == "wt.exe" {
        let ps = resolve_windows_launch_target("powershell.exe");
        if Path::new(&ps).exists() {
            return ps;
        }
        return resolve_windows_launch_target("cmd.exe");
    }
    if lower == "snippingtool.exe" {
        return "ms-screenclip:".to_string();
    }
    trimmed.to_string()
}

#[cfg(windows)]
fn shell_execute_open(target: &str, verb: &str) -> Result<(), String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::GetLastError;
    use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SHELLEXECUTEINFOW};
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let verb_w: Vec<u16> = OsStr::new(verb).encode_wide().chain(std::iter::once(0)).collect();
    let is_shell = target.to_lowercase().starts_with("shell:");
    let file_str = if is_shell { "explorer.exe" } else { target };
    let file_w: Vec<u16> = OsStr::new(file_str).encode_wide().chain(std::iter::once(0)).collect();
    let params_w: Option<Vec<u16>> = if is_shell {
        Some(OsStr::new(target).encode_wide().chain(std::iter::once(0)).collect())
    } else {
        None
    };

    let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
    info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
    info.fMask = 0;
    info.lpVerb = verb_w.as_ptr();
    info.lpFile = file_w.as_ptr();
    info.lpParameters = params_w.as_ref().map_or(std::ptr::null(), |v| v.as_ptr());
    info.nShow = SW_SHOWNORMAL;
    let ok = unsafe { ShellExecuteExW(&mut info) };
    if ok == 0 {
        let code = unsafe { GetLastError() };
        return Err(format!("Could not launch {target} (Windows error {code})."));
    }
    Ok(())
}

#[tauri::command]
fn launch_app(target: String) -> Result<(), String> {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return Err("Missing app target.".into());
    }
    #[cfg(windows)]
    {
        if !is_allowed_windows_app_target(trimmed) {
            return Err("App path does not exist.".into());
        }
        let resolved = resolve_windows_launch_target(trimmed);
        shell_execute_open(&resolved, "open")
    }
    #[cfg(not(windows))]
    {
        Err("Launching desktop apps works when Canopy runs on Windows.".into())
    }
}

#[tauri::command]
async fn pick_app_file() -> Result<Option<InstalledApp>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        {
            let file = rfd::FileDialog::new()
                .set_title("Select an app or shortcut")
                .add_filter("Apps & Shortcuts", &["exe", "lnk", "url", "bat", "cmd", "appref-ms"])
                .pick_file();
            Ok(file.map(|path| {
                let name = path
                    .file_stem()
                    .map(|s| s.to_string_lossy().into_owned())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| path.display().to_string());
                InstalledApp {
                    name,
                    target: path.display().to_string(),
                    category: "Custom".into(),
                }
            }))
        }
        #[cfg(not(windows))]
        {
            Err("Browse opens when Canopy runs on Windows.".into())
        }
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn pick_app_files() -> Result<Vec<InstalledApp>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        {
            let files = rfd::FileDialog::new()
                .set_title("Select apps or shortcuts")
                .add_filter("Apps & Shortcuts", &["exe", "lnk", "url", "bat", "cmd", "appref-ms"])
                .pick_files();
            Ok(files
                .unwrap_or_default()
                .into_iter()
                .map(|path| {
                    let name = path
                        .file_stem()
                        .map(|s| s.to_string_lossy().into_owned())
                        .filter(|s| !s.is_empty())
                        .unwrap_or_else(|| path.display().to_string());
                    InstalledApp {
                        name,
                        target: path.display().to_string(),
                        category: "Custom".into(),
                    }
                })
                .collect())
        }
        #[cfg(not(windows))]
        {
            Err("Browse opens when Canopy runs on Windows.".into())
        }
    })
    .await
    .map_err(|err| err.to_string())?
}

fn scan_shortcuts_dir(
    root: &Path,
    depth: usize,
    out: &mut Vec<InstalledApp>,
    seen_names: &mut HashSet<String>,
) {
    if depth > 3 || out.len() >= 400 {
        return;
    }
    let entries = match std::fs::read_dir(root) {
        Ok(entries) => entries,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        if out.len() >= 400 {
            return;
        }
        let path = entry.path();
        let meta = match entry.metadata() {
            Ok(meta) => meta,
            Err(_) => continue,
        };
        if meta.is_dir() {
            scan_shortcuts_dir(&path, depth + 1, out, seen_names);
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
            .unwrap_or_default();
        if ext != "lnk" && ext != "url" {
            continue;
        }
        let stem = match path.file_stem().and_then(|s| s.to_str()) {
            Some(s) if !s.trim().is_empty() => s.trim().to_string(),
            _ => continue,
        };
        let stem_lower = stem.to_lowercase();
        if stem_lower.starts_with("uninstall")
            || stem_lower.starts_with("readme")
            || stem_lower.starts_with("help")
        {
            continue;
        }
        if !seen_names.insert(stem_lower) {
            continue;
        }
        let category = path
            .parent()
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "Apps".into());
        out.push(InstalledApp {
            name: stem,
            target: path.display().to_string(),
            category,
        });
    }
}

#[tauri::command]
async fn list_installed_apps() -> Result<Vec<InstalledApp>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        #[cfg(windows)]
        {
            if let Ok(program_data) = std::env::var("ProgramData") {
                scan_shortcuts_dir(
                    &PathBuf::from(program_data)
                        .join("Microsoft")
                        .join("Windows")
                        .join("Start Menu")
                        .join("Programs"),
                    0,
                    &mut out,
                    &mut seen,
                );
            }
            if let Ok(app_data) = std::env::var("APPDATA") {
                scan_shortcuts_dir(
                    &PathBuf::from(app_data)
                        .join("Microsoft")
                        .join("Windows")
                        .join("Start Menu")
                        .join("Programs"),
                    0,
                    &mut out,
                    &mut seen,
                );
            }
            if let Some(desktop) = dirs::desktop_dir() {
                let start_len = out.len();
                scan_shortcuts_dir(&desktop, 0, &mut out, &mut seen);
                for item in &mut out[start_len..] {
                    item.category = "Desktop".into();
                }
            }
            if let Ok(public_dir) = std::env::var("PUBLIC") {
                let public_desktop = PathBuf::from(public_dir).join("Desktop");
                if public_desktop.is_dir() {
                    let start_len = out.len();
                    scan_shortcuts_dir(&public_desktop, 0, &mut out, &mut seen);
                    for item in &mut out[start_len..] {
                        item.category = "Desktop".into();
                    }
                }
            }
        }
        out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(out)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[cfg(windows)]
fn find_desktop_host_hwnd() -> *mut core::ffi::c_void {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowExW, FindWindowW};
    unsafe {
        let progman_cls: Vec<u16> = "Progman\0".encode_utf16().collect();
        let worker_cls: Vec<u16> = "WorkerW\0".encode_utf16().collect();
        let defview_cls: Vec<u16> = "SHELLDLL_DefView\0".encode_utf16().collect();

        let progman = FindWindowW(progman_cls.as_ptr(), std::ptr::null());
        if !progman.is_null() {
            let defview: HWND = FindWindowExW(progman, std::ptr::null_mut(), defview_cls.as_ptr(), std::ptr::null());
            if !defview.is_null() {
                return progman as _;
            }
        }
        let mut worker: HWND = std::ptr::null_mut();
        loop {
            worker = FindWindowExW(std::ptr::null_mut(), worker, worker_cls.as_ptr(), std::ptr::null());
            if worker.is_null() {
                break;
            }
            let found = FindWindowExW(worker, std::ptr::null_mut(), defview_cls.as_ptr(), std::ptr::null());
            if !found.is_null() {
                return worker as _;
            }
        }
        std::ptr::null_mut()
    }
}

#[cfg(windows)]
fn hwnd_class_name(hwnd: windows_sys::Win32::Foundation::HWND) -> String {
    use windows_sys::Win32::UI::WindowsAndMessaging::GetClassNameW;
    if hwnd.is_null() {
        return String::new();
    }
    let mut buf = [0u16; 64];
    let len = unsafe { GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
    if len <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..len as usize])
}

#[cfg(windows)]
fn attach_board_owner_to_desktop(hwnd_raw: isize, detach: bool) {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, IsWindow, SetWindowLongPtrW, GWLP_HWNDPARENT,
    };
    if hwnd_raw == 0 {
        return;
    }
    let hwnd = hwnd_raw as HWND;
    unsafe {
        if IsWindow(hwnd) == 0 {
            return;
        }
        let target_owner = if detach {
            0isize
        } else {
            let host = find_desktop_host_hwnd();
            if host.is_null() {
                return;
            }
            host as isize
        };
        let current = GetWindowLongPtrW(hwnd, GWLP_HWNDPARENT);
        if current != target_owner {
            SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, target_owner);
        }
    }
}

#[cfg(windows)]
fn window_is_cloaked(hwnd: windows_sys::Win32::Foundation::HWND) -> bool {
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    let mut cloaked: u32 = 0;
    let hr = unsafe {
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED as u32,
            &mut cloaked as *mut u32 as *mut core::ffi::c_void,
            std::mem::size_of::<u32>() as u32,
        )
    };
    hr == 0 && cloaked != 0
}

#[cfg(windows)]
fn pin_hwnd_above_desktop(hwnd_raw: isize) {
    use windows_sys::Win32::Foundation::{HWND, RECT};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindow, GetWindowLongPtrW, GetWindowRect, IsIconic, IsWindow, IsWindowVisible,
        SetWindowPos, ShowWindowAsync, GWL_EXSTYLE, GW_HWNDPREV, HWND_BOTTOM, HWND_TOP,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_SHOWNOACTIVATE, WS_EX_TOOLWINDOW,
        WS_EX_TOPMOST,
    };

    if SHUTTING_DOWN.load(Ordering::Acquire) || PEEK_ACTIVE.load(Ordering::Relaxed) || hwnd_raw == 0 {
        return;
    }
    let hwnd = hwnd_raw as HWND;
    unsafe {
        if IsWindow(hwnd) == 0 {
            return;
        }
        if IsIconic(hwnd) != 0 {
            let _ = ShowWindowAsync(hwnd, SW_SHOWNOACTIVATE);
        }
        // Re-verify Progman/WorkerW owner so explorer.exe restarts recover automatically
        attach_board_owner_to_desktop(hwnd_raw, false);

        let desktop_host = find_desktop_host_hwnd() as HWND;
        if desktop_host.is_null() {
            SetWindowPos(hwnd, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            return;
        }

        let own = board_hwnds_snapshot();
        let mut cur = desktop_host;
        let mut anchor: HWND = std::ptr::null_mut();
        for _ in 0..512 {
            cur = GetWindow(cur, GW_HWNDPREV);
            if cur.is_null() {
                break;
            }
            if cur == hwnd || own.contains(&(cur as isize)) {
                continue;
            }
            if IsWindowVisible(cur) == 0 || IsIconic(cur) != 0 || window_is_cloaked(cur) {
                continue;
            }
            let ex = GetWindowLongPtrW(cur, GWL_EXSTYLE);
            if (ex & (WS_EX_TOPMOST as isize)) != 0 || (ex & (WS_EX_TOOLWINDOW as isize)) != 0 {
                continue;
            }
            let mut rect: RECT = std::mem::zeroed();
            if GetWindowRect(cur, &mut rect) == 0
                || (rect.right - rect.left) <= 1
                || (rect.bottom - rect.top) <= 1
            {
                continue;
            }
            let cls = hwnd_class_name(cur);
            if matches!(
                cls.as_str(),
                "Shell_TrayWnd"
                    | "Shell_SecondaryTrayWnd"
                    | "Progman"
                    | "WorkerW"
                    | "NotifyIconOverflowWindow"
                    | "Windows.UI.Core.CoreWindow"
            ) {
                continue;
            }
            anchor = cur;
            break;
        }

        let insert_after = if !anchor.is_null() { anchor } else { HWND_TOP };
        SetWindowPos(hwnd, insert_after, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
}

#[cfg(windows)]
fn reanchor_all_boards() {
    if SHUTTING_DOWN.load(Ordering::Acquire) || PEEK_ACTIVE.load(Ordering::Relaxed) {
        return;
    }
    for hwnd_raw in board_hwnds_snapshot() {
        pin_hwnd_above_desktop(hwnd_raw);
    }
}

#[cfg(windows)]
static WIN_D_TIMER_ID: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
#[cfg(windows)]
static WIN_D_LAST_REANCHOR_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[cfg(windows)]
unsafe extern "system" fn win_d_event_proc(
    _hook: windows_sys::Win32::UI::Accessibility::HWINEVENTHOOK,
    event: u32,
    hwnd: windows_sys::Win32::Foundation::HWND,
    _id_object: i32,
    _id_child: i32,
    _id_event_thread: u32,
    _dwms_event_time: u32,
) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SetTimer, EVENT_SYSTEM_MINIMIZEEND, EVENT_SYSTEM_MINIMIZESTART,
    };
    if SHUTTING_DOWN.load(Ordering::Acquire) || PEEK_ACTIVE.load(Ordering::Relaxed) || board_hwnds_snapshot().is_empty() {
        return;
    }
    let is_minimize = event == EVENT_SYSTEM_MINIMIZESTART || event == EVENT_SYSTEM_MINIMIZEEND;
    let is_shell = if !is_minimize {
        matches!(
            hwnd_class_name(hwnd).as_str(),
            "WorkerW" | "Progman" | "SysListView32" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
        )
    } else {
        false
    };
    // Skip ordinary app focus switches (Alt-Tab / browser clicks) to avoid walking 512 HWNDs constantly.
    if !is_minimize && !is_shell {
        return;
    }
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let prev = WIN_D_LAST_REANCHOR_MS.load(Ordering::Relaxed);
    if now_ms.saturating_sub(prev) >= 80 {
        WIN_D_LAST_REANCHOR_MS.store(now_ms, Ordering::Relaxed);
        reanchor_all_boards();
    }
    let tid = SetTimer(std::ptr::null_mut(), WIN_D_TIMER_ID.load(Ordering::Relaxed), 140, None);
    if tid != 0 {
        WIN_D_TIMER_ID.store(tid, Ordering::Relaxed);
    }
}

#[cfg(windows)]
fn start_win_d_watcher_thread() {
    std::thread::spawn(|| {
        use windows_sys::Win32::System::Threading::GetCurrentThreadId;
        use windows_sys::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent};
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetMessageW, KillTimer, PeekMessageW, EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_MINIMIZEEND, EVENT_SYSTEM_MINIMIZESTART, MSG, PM_NOREMOVE,
            WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS, WM_TIMER,
        };

        unsafe {
            let mut msg: MSG = std::mem::zeroed();
            PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);
            WIN_D_THREAD_ID.store(GetCurrentThreadId(), Ordering::Relaxed);

            let flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
            let hook_fg = SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                std::ptr::null_mut(),
                Some(win_d_event_proc),
                0,
                0,
                flags,
            );
            let hook_min = SetWinEventHook(
                EVENT_SYSTEM_MINIMIZESTART,
                EVENT_SYSTEM_MINIMIZEEND,
                std::ptr::null_mut(),
                Some(win_d_event_proc),
                0,
                0,
                flags,
            );

            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_TIMER {
                    let tid = WIN_D_TIMER_ID.swap(0, Ordering::Relaxed);
                    if tid != 0 {
                        let _ = KillTimer(std::ptr::null_mut(), tid);
                    }
                    reanchor_all_boards();
                } else if msg.message == WM_CANOPY_REANCHOR {
                    reanchor_all_boards();
                }
            }

            if !hook_fg.is_null() {
                let _ = UnhookWinEvent(hook_fg);
            }
            if !hook_min.is_null() {
                let _ = UnhookWinEvent(hook_min);
            }
        }
    });
}

fn pin_window_above_desktop(win: &tauri::WebviewWindow) {
    #[cfg(windows)]
    {
        if let Ok(hwnd) = win.hwnd() {
            pin_hwnd_above_desktop(hwnd.0 as isize);
        }
    }
    #[cfg(not(windows))]
    {
        let _ = win;
    }
}

fn close_all_board_windows(app: &tauri::AppHandle) {
    for (label, win) in app.webview_windows() {
        if label.starts_with("board-") {
            #[cfg(windows)]
            if let Ok(hwnd) = win.hwnd() {
                let raw = hwnd.0 as isize;
                unregister_board_hwnd(raw);
                attach_board_owner_to_desktop(raw, true);
            }
            let _ = win.hide();
            let _ = win.destroy();
        }
    }
}

#[derive(Deserialize)]
struct DesktopBoardSpec {
    id: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

static SYNC_BOARDS_LOCK: std::sync::OnceLock<Mutex<()>> = std::sync::OnceLock::new();

#[tauri::command]
async fn sync_desktop_boards(
    app: tauri::AppHandle,
    boards: Vec<DesktopBoardSpec>,
    peek: bool,
) -> Result<usize, String> {
    let _guard = SYNC_BOARDS_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "Desktop board sync lock poisoned.".to_string())?;
    PEEK_ACTIVE.store(peek, Ordering::Relaxed);
    let mut seen_ids: HashSet<String> = HashSet::new();
    let unique_boards: Vec<DesktopBoardSpec> = boards
        .into_iter()
        .filter(|b| seen_ids.insert(b.id.clone()))
        .collect();
    let keep: HashSet<String> = unique_boards.iter().map(|b| format!("board-{}", b.id)).collect();
    for (label, win) in app.webview_windows() {
        if label.starts_with("board-") && !keep.contains(&label) {
            #[cfg(windows)]
            if let Ok(hwnd) = win.hwnd() {
                let raw = hwnd.0 as isize;
                unregister_board_hwnd(raw);
                attach_board_owner_to_desktop(raw, true);
            }
            let _ = win.hide();
            let _ = win.destroy();
        }
    }

    let monitors = app.available_monitors().unwrap_or_default();
    let mut claimed: HashSet<usize> = HashSet::new();
    let mut active = 0usize;
    for (idx, spec) in unique_boards.into_iter().enumerate() {
        let label = format!("board-{}", spec.id);
        let fallback_w = spec.w.max(640.0);
        let fallback_h = spec.h.max(480.0);
        // Match board to the closest unclaimed monitor by scaled work-area position
        let matched_idx = monitors
            .iter()
            .enumerate()
            .filter(|(m_idx, _)| !claimed.contains(m_idx))
            .min_by(|(_, a), (_, b)| {
                let sa = a.scale_factor();
                let sb = b.scale_factor();
                let waa = a.work_area();
                let wab = b.work_area();
                let da = ((waa.position.x as f64 / sa) - spec.x).powi(2)
                    + ((waa.position.y as f64 / sa) - spec.y).powi(2);
                let db = ((wab.position.x as f64 / sb) - spec.x).powi(2)
                    + ((wab.position.y as f64 / sb) - spec.y).powi(2);
                da.partial_cmp(&db).unwrap_or(std::cmp::Ordering::Equal)
            })
            .map(|(m_idx, _)| m_idx)
            .or_else(|| if idx < monitors.len() { Some(idx) } else { monitors.first().map(|_| 0) });
        if let Some(m_idx) = matched_idx {
            claimed.insert(m_idx);
        }
        let matched_mon = matched_idx.and_then(|m_idx| monitors.get(m_idx));
        let matched_wa = matched_mon.map(|m| m.work_area().clone());
        if let Some(existing) = app.get_webview_window(&label) {
            #[cfg(windows)]
            if let Ok(hwnd) = existing.hwnd() {
                let raw = hwnd.0 as isize;
                register_board_hwnd(raw);
                attach_board_owner_to_desktop(raw, peek);
            }
            if let Some(wa) = matched_wa {
                let _ = existing.set_position(PhysicalPosition::new(wa.position.x, wa.position.y));
                let _ = existing.set_size(PhysicalSize::new(wa.size.width, wa.size.height));
            } else {
                let _ = existing.set_position(LogicalPosition::new(spec.x, spec.y));
                let _ = existing.set_size(LogicalSize::new(fallback_w, fallback_h));
            }
            let _ = existing.show();
            if peek {
                let _ = existing.set_always_on_top(true);
            } else {
                let _ = existing.set_always_on_top(false);
                pin_window_above_desktop(&existing);
            }
        } else {
            let url = format!("index.html?board={}", spec.id);
            let mut builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url.into()))
                .title("Canopy Desktop Board")
                .decorations(false)
                .transparent(true)
                .skip_taskbar(true)
                .shadow(false)
                .resizable(false);
            if let Some(wa) = &matched_wa {
                let scale = matched_mon.map(|m| m.scale_factor()).unwrap_or(1.0);
                builder = builder
                    .position(wa.position.x as f64 / scale, wa.position.y as f64 / scale)
                    .inner_size(wa.size.width as f64 / scale, wa.size.height as f64 / scale);
            } else {
                builder = builder.position(spec.x, spec.y).inner_size(fallback_w, fallback_h);
            }
            let built = builder.build().map_err(|err| err.to_string())?;
            if let Some(wa) = matched_wa {
                let _ = built.set_position(PhysicalPosition::new(wa.position.x, wa.position.y));
                let _ = built.set_size(PhysicalSize::new(wa.size.width, wa.size.height));
            }
            install_desktop_board_style(&built);
            #[cfg(windows)]
            if let Ok(hwnd) = built.hwnd() {
                let raw = hwnd.0 as isize;
                register_board_hwnd(raw);
                attach_board_owner_to_desktop(raw, peek);
            }
            if peek {
                let _ = built.set_always_on_top(true);
            } else {
                pin_window_above_desktop(&built);
            }
        }
        active += 1;
    }
    Ok(active)
}

#[tauri::command]
fn close_desktop_panels(app: tauri::AppHandle) {
    close_all_board_windows(&app);
}

#[tauri::command]
fn broadcast_state_sync(app: tauri::AppHandle, window: tauri::WebviewWindow) {
    let sender = window.label();
    for (label, _win) in app.webview_windows() {
        if label != sender {
            let _ = app.emit_to(&label, "canopy:state-sync", ());
        }
    }
}

#[tauri::command]
fn set_auto_start(enable: bool, prefer_admin: Option<bool>) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let want_admin = prefer_admin.unwrap_or_else(is_elevated);
        if enable {
            let exe = std::env::current_exe().map_err(|err| err.to_string())?;
            let tr = format!("\"{}\"", exe.display());
            if want_admin {
                let task_status = std::process::Command::new("schtasks.exe")
                    .args(["/Create", "/TN", "Canopy", "/TR", &tr, "/SC", "ONLOGON", "/RL", "HIGHEST", "/F"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .status();
                let created = matches!(task_status, Ok(s) if s.success());
                if created {
                    if let Ok(key) = hkcu.open_subkey_with_flags(
                        r"Software\Microsoft\Windows\CurrentVersion\Run",
                        winreg::enums::KEY_SET_VALUE,
                    ) {
                        let _ = key.delete_value("Canopy");
                    }
                    return Ok(());
                }
                if !is_elevated() {
                    use std::ffi::OsStr;
                    use std::os::windows::ffi::OsStrExt;
                    use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SHELLEXECUTEINFOW};
                    use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;
                    let verb: Vec<u16> = "runas\0".encode_utf16().collect();
                    let file: Vec<u16> = OsStr::new("schtasks.exe").encode_wide().chain(std::iter::once(0)).collect();
                    let params = format!("/Create /TN \"Canopy\" /TR \"\\\"{}\\\"\" /SC ONLOGON /RL HIGHEST /F", exe.display());
                    let params_w: Vec<u16> = OsStr::new(&params).encode_wide().chain(std::iter::once(0)).collect();
                    let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
                    info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
                    info.lpVerb = verb.as_ptr();
                    info.lpFile = file.as_ptr();
                    info.lpParameters = params_w.as_ptr();
                    info.nShow = SW_HIDE;
                    if unsafe { ShellExecuteExW(&mut info) } != 0 {
                        if let Ok(key) = hkcu.open_subkey_with_flags(
                            r"Software\Microsoft\Windows\CurrentVersion\Run",
                            winreg::enums::KEY_SET_VALUE,
                        ) {
                            let _ = key.delete_value("Canopy");
                        }
                        return Ok(());
                    }
                    return Err("UAC prompt was cancelled — could not enable Administrator startup.".into());
                }
                return Err("Could not register Administrator startup task.".into());
            } else {
                let _ = std::process::Command::new("schtasks.exe")
                    .args(["/Delete", "/TN", "Canopy", "/F"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .status();
                let (key, _) = hkcu
                    .create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run")
                    .map_err(|err| err.to_string())?;
                key.set_value("Canopy", &tr).map_err(|err| err.to_string())?;
                Ok(())
            }
        } else {
            let _ = std::process::Command::new("schtasks.exe")
                .args(["/Delete", "/TN", "Canopy", "/F"])
                .creation_flags(CREATE_NO_WINDOW)
                .status();
            if let Ok(key) = hkcu.open_subkey_with_flags(
                r"Software\Microsoft\Windows\CurrentVersion\Run",
                winreg::enums::KEY_SET_VALUE,
            ) {
                match key.delete_value("Canopy") {
                    Ok(()) => {}
                    Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
                    Err(err) => return Err(err.to_string()),
                }
            }
            Ok(())
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (enable, prefer_admin);
        Err("Auto-start registers when Canopy runs on Windows.".into())
    }
}

#[tauri::command]
fn set_admin_startup_mode(enable: bool, auto_start: bool) -> Result<String, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        if enable {
            if auto_start {
                set_auto_start(true, Some(true))?;
                return Ok("Administrator startup task enabled (UAC bypassed on login).".into());
            }
            return Ok("Administrator mode preference saved.".into());
        } else {
            let _ = std::process::Command::new("schtasks.exe")
                .args(["/Delete", "/TN", "Canopy", "/F"])
                .creation_flags(CREATE_NO_WINDOW)
                .status();
            if auto_start {
                set_auto_start(true, Some(false))?;
            }
            return Ok("Switched back to Normal user mode.".into());
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (enable, auto_start);
        Ok("Saved for Windows app.".into())
    }
}

#[cfg(windows)]
fn spawn_unelevated(exe: &Path, args: &str) -> Result<(), String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, HANDLE};
    use windows_sys::Win32::Security::{
        DuplicateTokenEx, SecurityImpersonation, TokenPrimary, TOKEN_DUPLICATE, TOKEN_QUERY,
    };
    use windows_sys::Win32::System::Threading::{
        CreateProcessWithTokenW, OpenProcess, OpenProcessToken, LOGON_WITH_PROFILE,
        PROCESS_INFORMATION, PROCESS_QUERY_LIMITED_INFORMATION, STARTUPINFOW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetShellWindow, GetWindowThreadProcessId};
    const MAXIMUM_ALLOWED: u32 = 0x0200_0000;

    unsafe {
        let shell = GetShellWindow();
        if shell.is_null() {
            return Err("Explorer shell window is not running.".into());
        }
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(shell, &mut pid);
        if pid == 0 {
            return Err("Could not locate Explorer process.".into());
        }
        let proc_h: HANDLE = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if proc_h.is_null() {
            return Err(format!("OpenProcess failed ({}).", GetLastError()));
        }
        let mut shell_tok: HANDLE = std::ptr::null_mut();
        let tok_ok = OpenProcessToken(proc_h, TOKEN_DUPLICATE | TOKEN_QUERY, &mut shell_tok);
        let _ = CloseHandle(proc_h);
        if tok_ok == 0 || shell_tok.is_null() {
            return Err(format!("OpenProcessToken failed ({}).", GetLastError()));
        }
        let mut primary_tok: HANDLE = std::ptr::null_mut();
        let dup_ok = DuplicateTokenEx(
            shell_tok,
            MAXIMUM_ALLOWED,
            std::ptr::null(),
            SecurityImpersonation,
            TokenPrimary,
            &mut primary_tok,
        );
        let _ = CloseHandle(shell_tok);
        if dup_ok == 0 || primary_tok.is_null() {
            return Err(format!("DuplicateTokenEx failed ({}).", GetLastError()));
        }

        let app_w: Vec<u16> = OsStr::new(exe).encode_wide().chain(std::iter::once(0)).collect();
        let cmdline = if args.is_empty() {
            format!("\"{}\"", exe.display())
        } else {
            format!("\"{}\" {args}", exe.display())
        };
        let mut cmd_w: Vec<u16> = OsStr::new(&cmdline).encode_wide().chain(std::iter::once(0)).collect();
        let mut si: STARTUPINFOW = std::mem::zeroed();
        si.cb = std::mem::size_of::<STARTUPINFOW>() as u32;
        let mut pi: PROCESS_INFORMATION = std::mem::zeroed();
        let ok = CreateProcessWithTokenW(
            primary_tok,
            LOGON_WITH_PROFILE,
            app_w.as_ptr(),
            cmd_w.as_mut_ptr(),
            0,
            std::ptr::null(),
            std::ptr::null(),
            &mut si,
            &mut pi,
        );
        let _ = CloseHandle(primary_tok);
        if ok == 0 {
            return Err(format!("CreateProcessWithTokenW failed ({}).", GetLastError()));
        }
        if !pi.hThread.is_null() {
            let _ = CloseHandle(pi.hThread);
        }
        if !pi.hProcess.is_null() {
            let _ = CloseHandle(pi.hProcess);
        }
        Ok(())
    }
}

#[tauri::command]
fn relaunch_as_admin(app: tauri::AppHandle, elevated: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SHELLEXECUTEINFOW};
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        release_single_instance_mutex();
        if elevated {
            let verb: Vec<u16> = "runas\0".encode_utf16().collect();
            let file: Vec<u16> = OsStr::new(&exe).encode_wide().chain(std::iter::once(0)).collect();
            let params: Vec<u16> = "--relaunch\0".encode_utf16().collect();
            let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
            info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
            info.lpVerb = verb.as_ptr();
            info.lpFile = file.as_ptr();
            info.lpParameters = params.as_ptr();
            info.nShow = SW_SHOWNORMAL;
            if unsafe { ShellExecuteExW(&mut info) } == 0 {
                let _ = acquire_single_instance();
                return Err("UAC prompt was cancelled.".into());
            }
        } else if is_elevated() {
            if let Err(err) = spawn_unelevated(&exe, "--relaunch") {
                let _ = acquire_single_instance();
                return Err(format!("Could not switch to Normal mode: {err}"));
            }
        } else {
            let spawned = std::process::Command::new(&exe).arg("--relaunch").spawn();
            if spawned.is_err() {
                let _ = acquire_single_instance();
                return Err("Could not relaunch Canopy.".into());
            }
        }
        shutdown_canopy(&app);
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (app, elevated);
        Err("Relaunch works when Canopy runs on Windows.".into())
    }
}

#[tauri::command]
fn auto_start_enabled() -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        const CREATE_NO_WINDOW: u32 = 0x08000000;
        if let Ok(status) = std::process::Command::new("schtasks.exe")
            .args(["/Query", "/TN", "Canopy"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if status.status.success() {
                return true;
            }
        }
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let Ok(key) = hkcu.open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run") else {
            return false;
        };
        key.get_value::<String, _>("Canopy").is_ok()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

#[tauri::command]
fn set_minimize_to_tray(enable: bool) {
    MINIMIZE_TO_TRAY.store(enable, Ordering::Relaxed);
}

#[cfg(windows)]
fn resolve_known_folder(folder_id: &windows::core::GUID) -> Option<String> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{SHGetKnownFolderPath, KF_FLAG_DEFAULT};
    unsafe {
        let pwstr = SHGetKnownFolderPath(folder_id, KF_FLAG_DEFAULT, None).ok()?;
        let path = pwstr.to_string().ok();
        CoTaskMemFree(Some(pwstr.0 as *const core::ffi::c_void));
        path.filter(|p| !p.trim().is_empty() && Path::new(p).is_dir())
    }
}

#[tauri::command]
fn get_windows_folders() -> WindowsFolders {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Shell::{FOLDERID_Desktop, FOLDERID_Documents, FOLDERID_Downloads};
        let desktop = resolve_known_folder(&FOLDERID_Desktop)
            .or_else(|| dirs::desktop_dir().map(|p| p.display().to_string()))
            .unwrap_or_default();
        let downloads = resolve_known_folder(&FOLDERID_Downloads)
            .or_else(|| dirs::download_dir().map(|p| p.display().to_string()))
            .unwrap_or_default();
        let documents = resolve_known_folder(&FOLDERID_Documents)
            .or_else(|| dirs::document_dir().map(|p| p.display().to_string()))
            .unwrap_or_default();
        WindowsFolders { desktop, downloads, documents }
    }
    #[cfg(not(windows))]
    {
        WindowsFolders {
            desktop: dirs::desktop_dir().map(|p| p.display().to_string()).unwrap_or_default(),
            downloads: dirs::download_dir().map(|p| p.display().to_string()).unwrap_or_default(),
            documents: dirs::document_dir().map(|p| p.display().to_string()).unwrap_or_default(),
        }
    }
}

fn friendly_monitor_name(raw: Option<&str>, idx: usize, total: usize) -> String {
    let trimmed = raw.unwrap_or("").trim();
    let upper = trimmed.to_ascii_uppercase();
    let is_gdi_device = upper.starts_with("\\\\.\\DISPLAY")
        || (upper.starts_with("DISPLAY") && upper[7..].chars().all(|c| c.is_ascii_digit()));
    if trimmed.is_empty() || is_gdi_device {
        if total <= 1 {
            "Primary Display".to_string()
        } else {
            format!("Display {}", idx + 1)
        }
    } else {
        trimmed.to_string()
    }
}

#[tauri::command]
fn list_monitors(window: tauri::Window) -> Result<Vec<MonitorInfo>, String> {
    let primary_name = window
        .primary_monitor()
        .ok()
        .flatten()
        .and_then(|m| m.name().map(|n| n.to_string()));
    let primary_pos = window
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| (m.position().x, m.position().y));
    let monitors = window.available_monitors().map_err(|err| err.to_string())?;
    let total = monitors.len();
    let mut out: Vec<MonitorInfo> = monitors
        .into_iter()
        .enumerate()
        .map(|(idx, monitor)| {
            let scale = monitor.scale_factor();
            let wa = monitor.work_area();
            let width = ((wa.size.width as f64) / scale).round().max(1.0) as u32;
            let height = ((wa.size.height as f64) / scale).round().max(1.0) as u32;
            let x = ((wa.position.x as f64) / scale).round() as i32;
            let y = ((wa.position.y as f64) / scale).round() as i32;
            let pos = monitor.position();
            let raw_name = monitor.name().map(|n| n.trim().to_string());
            let name = friendly_monitor_name(raw_name.as_deref(), idx, total);
            let is_primary = match (&primary_name, &primary_pos) {
                (Some(pn), _) if raw_name.as_deref() == Some(pn.as_str()) => true,
                (_, Some((px, py))) => pos.x == *px && pos.y == *py,
                _ => pos.x == 0 && pos.y == 0,
            };
            MonitorInfo {
                name,
                width,
                height,
                x,
                y,
                primary: is_primary,
                scale,
            }
        })
        .collect();
    if !out.is_empty() && !out.iter().any(|m| m.primary) {
        out[0].primary = true;
    }
    Ok(out)
}

fn wallpaper_mime_type(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
        Some("image/png")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else if bytes.starts_with(b"BM") {
        Some("image/bmp")
    } else {
        None
    }
}

fn windows_wallpaper_fit(style: &str, tile: &str) -> &'static str {
    if tile.trim() == "1" {
        return "tile";
    }
    match style.trim() {
        "6" => "fit",
        "2" => "stretch",
        "0" => "center",
        "22" => "span",
        _ => "fill",
    }
}

fn parse_win_rgb_color(raw: &str) -> String {
    let parts: Vec<u8> = raw
        .split_whitespace()
        .filter_map(|p| p.parse::<u8>().ok())
        .collect();
    if parts.len() == 3 {
        format!("#{:02x}{:02x}{:02x}", parts[0], parts[1], parts[2])
    } else {
        "#10120e".to_string()
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowsWallpaperInfo {
    data_url: Option<String>,
    background_color: String,
    fit: String,
    screen_width: f64,
    screen_height: f64,
    work_offset_x: f64,
    work_offset_y: f64,
}

#[cfg(windows)]
fn schedule_wallpaper_changed_emit() {
    if SHUTTING_DOWN.load(Ordering::Acquire) {
        return;
    }
    use std::time::{SystemTime, UNIX_EPOCH};
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let prev = LAST_WALLPAPER_EMIT_MS.load(Ordering::Relaxed);
    if now_ms.saturating_sub(prev) < 250 {
        return;
    }
    LAST_WALLPAPER_EMIT_MS.store(now_ms, Ordering::Relaxed);
    std::thread::spawn(|| {
        // Short delay lets Windows finish writing TranscodedWallpaper before boards re-read it.
        std::thread::sleep(std::time::Duration::from_millis(220));
        if let Some(app) = WALLPAPER_APP_HANDLE.get() {
            let _ = app.emit("canopy:wallpaper-changed", ());
        }
    });
}

#[cfg(windows)]
unsafe extern "system" fn wallpaper_listener_wnd_proc(
    hwnd: windows_sys::Win32::Foundation::HWND,
    msg: u32,
    wparam: usize,
    lparam: isize,
) -> isize {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        DefWindowProcW, SPI_SETDESKWALLPAPER, WM_DISPLAYCHANGE, WM_ENDSESSION, WM_SETTINGCHANGE,
    };
    if msg == WM_CANOPY_SHOW_MAIN {
        if let Some(app) = WALLPAPER_APP_HANDLE.get() {
            show_main_window(app);
        }
        return 0;
    }
    if msg == WM_ENDSESSION && wparam != 0 {
        restore_desktop_icons_if_hidden();
        return 0;
    }
    if (msg == WM_SETTINGCHANGE && (wparam == SPI_SETDESKWALLPAPER as usize || wparam == 0))
        || msg == WM_DISPLAYCHANGE
    {
        schedule_wallpaper_changed_emit();
    }
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

#[cfg(windows)]
fn start_wallpaper_watcher(app: tauri::AppHandle) {
    let _ = WALLPAPER_APP_HANDLE.set(app.clone());

    // 1. Hidden top-level Win32 window receiving broadcast WM_SETTINGCHANGE & WM_DISPLAYCHANGE.
    std::thread::spawn(|| {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DispatchMessageW, GetMessageW, RegisterClassW, TranslateMessage,
            MSG, WNDCLASSW, WS_OVERLAPPED,
        };
        let class_name: Vec<u16> = "CanopyWallpaperListener\0".encode_utf16().collect();
        let win_name: Vec<u16> = "CanopyWallpaperListener\0".encode_utf16().collect();
        unsafe {
            let mut wc: WNDCLASSW = std::mem::zeroed();
            wc.lpfnWndProc = Some(wallpaper_listener_wnd_proc);
            wc.hInstance = std::ptr::null_mut();
            wc.lpszClassName = class_name.as_ptr();
            RegisterClassW(&wc);

            let hwnd = CreateWindowExW(
                0,
                class_name.as_ptr(),
                win_name.as_ptr(),
                WS_OVERLAPPED,
                0,
                0,
                0,
                0,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null(),
            );
            if hwnd.is_null() {
                return;
            }
            let _ = windows_sys::Win32::UI::WindowsAndMessaging::ChangeWindowMessageFilterEx(
                hwnd,
                WM_CANOPY_SHOW_MAIN,
                windows_sys::Win32::UI::WindowsAndMessaging::MSGFLT_ALLOW,
                std::ptr::null_mut(),
            );
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    });

    // 2. Watch %APPDATA%\Microsoft\Windows\Themes for TranscodedWallpaper / CachedFiles updates.
    if let Some(appdata) = std::env::var_os("APPDATA") {
        let themes_dir = PathBuf::from(appdata)
            .join("Microsoft")
            .join("Windows")
            .join("Themes");
        if themes_dir.is_dir() {
            if let Ok(mut watcher) = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
                if let Ok(event) = res {
                    if event.kind.is_access() {
                        return;
                    }
                    let hits_wallpaper = event.paths.iter().any(|p| {
                        let s = p.to_string_lossy().to_lowercase();
                        s.contains("transcodedwallpaper") || s.contains("cachedfiles")
                    });
                    if hits_wallpaper {
                        schedule_wallpaper_changed_emit();
                    }
                }
            }) {
                let _ = watcher.watch(&themes_dir, RecursiveMode::NonRecursive);
                if let Ok(mut guard) = app.state::<WallpaperWatcherState>().0.lock() {
                    *guard = Some(watcher);
                }
            }
        }
    }
}

#[tauri::command]
async fn get_windows_wallpaper(window: tauri::Window) -> Result<Option<WindowsWallpaperInfo>, String> {
    #[cfg(windows)]
    {
        let monitor = window
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| window.primary_monitor().ok().flatten());
        let (screen_width, screen_height, work_offset_x, work_offset_y) = if let Some(m) = monitor {
            let scale = m.scale_factor().max(1.0);
            let wa = m.work_area();
            let pos = m.position();
            let sz = m.size();
            (
                (sz.width as f64) / scale,
                (sz.height as f64) / scale,
                ((wa.position.x - pos.x) as f64) / scale,
                ((wa.position.y - pos.y) as f64) / scale,
            )
        } else {
            (1920.0, 1080.0, 0.0, 0.0)
        };

        tauri::async_runtime::spawn_blocking(move || {
            use base64::Engine as _;
            use windows_sys::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETDESKWALLPAPER};
            use winreg::enums::HKEY_CURRENT_USER;
            use winreg::RegKey;

            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            let desktop_key = hkcu.open_subkey("Control Panel\\Desktop").ok();
            let colors_key = hkcu.open_subkey("Control Panel\\Colors").ok();

            let reg_wallpaper: String = desktop_key
                .as_ref()
                .and_then(|k| k.get_value::<String, _>("WallPaper").ok())
                .map(|s| s.trim().to_string())
                .unwrap_or_default();
            let style: String = desktop_key
                .as_ref()
                .and_then(|k| k.get_value::<String, _>("WallpaperStyle").ok())
                .unwrap_or_else(|| "10".into());
            let tile: String = desktop_key
                .as_ref()
                .and_then(|k| k.get_value::<String, _>("TileWallpaper").ok())
                .unwrap_or_else(|| "0".into());
            let bg_raw: String = colors_key
                .as_ref()
                .and_then(|k| k.get_value::<String, _>("Background").ok())
                .unwrap_or_default();

            let fit = windows_wallpaper_fit(&style, &tile).to_string();
            let background_color = parse_win_rgb_color(&bg_raw);

            let mut buf = vec![0u16; 260];
            let ok = unsafe {
                SystemParametersInfoW(
                    SPI_GETDESKWALLPAPER,
                    buf.len() as u32,
                    buf.as_mut_ptr() as *mut core::ffi::c_void,
                    0,
                )
            };
            let spi_raw = if ok != 0 {
                let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                String::from_utf16_lossy(&buf[..len]).trim().to_string()
            } else {
                String::new()
            };

            // When both SPI and Registry are empty, Windows is using a Solid Color background.
            let mut data_url: Option<String> = None;
            if !spi_raw.is_empty() || !reg_wallpaper.is_empty() {
                let mut candidate: Option<PathBuf> = None;
                for raw in [&spi_raw, &reg_wallpaper] {
                    if !raw.is_empty() {
                        let p = PathBuf::from(raw);
                        if p.is_file() {
                            candidate = Some(p);
                            break;
                        }
                    }
                }
                if candidate.is_none() {
                    if let Some(appdata) = std::env::var_os("APPDATA") {
                        let transcoded = PathBuf::from(appdata)
                            .join("Microsoft")
                            .join("Windows")
                            .join("Themes")
                            .join("TranscodedWallpaper");
                        if transcoded.is_file() {
                            candidate = Some(transcoded);
                        }
                    }
                }
                if let Some(path) = candidate {
                    if let Ok(meta) = std::fs::metadata(&path) {
                        if meta.len() > 0 && meta.len() <= 16 * 1024 * 1024 {
                            if let Ok(bytes) = std::fs::read(&path) {
                                if let Some(mime) = wallpaper_mime_type(&bytes) {
                                    let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
                                    data_url = Some(format!("data:{};base64,{}", mime, encoded));
                                }
                            }
                        }
                    }
                }
            }

            Ok(Some(WindowsWallpaperInfo {
                data_url,
                background_color,
                fit,
                screen_width,
                screen_height,
                work_offset_x,
                work_offset_y,
            }))
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        Ok(None)
    }
}

#[tauri::command]
async fn pick_folder() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        {
            let folder = rfd::FileDialog::new()
                .set_title("Select folder for this panel")
                .pick_folder();
            Ok(folder.map(|path| path.display().to_string()))
        }
        #[cfg(not(windows))]
        {
            Err("Browse opens when Canopy runs on Windows.".into())
        }
    })
    .await
    .map_err(|err| err.to_string())?
}

fn validate_entry_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Enter a name.".into());
    }
    if trimmed == "." || trimmed == ".." || trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains(':') {
        return Err("Name cannot contain path separators or drive colons.".into());
    }
    Ok(trimmed.to_string())
}

fn create_folder_sync(parent: String, name: String) -> Result<String, String> {
    let parent_path = PathBuf::from(parent.trim());
    if !parent_path.is_dir() {
        return Err("Parent folder does not exist.".into());
    }
    let clean_name = validate_entry_name(&name)?;
    let target = parent_path.join(&clean_name);
    if target.exists() {
        return Err("A file or folder with that name already exists.".into());
    }
    std::fs::create_dir(&target).map_err(|err| err.to_string())?;
    Ok(target.display().to_string())
}

#[tauri::command]
async fn create_folder(parent: String, name: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || create_folder_sync(parent, name))
        .await
        .map_err(|err| err.to_string())?
}

fn rename_entry_sync(path: String, new_name: String) -> Result<String, String> {
    let source = PathBuf::from(path.trim());
    if !source.exists() {
        return Err("That file or folder no longer exists.".into());
    }
    let parent = source
        .parent()
        .ok_or_else(|| "Cannot rename a root drive.".to_string())?;
    let clean_name = validate_entry_name(&new_name)?;
    let target = parent.join(&clean_name);
    if target == source {
        return Ok(source.display().to_string());
    }
    let same_case_insensitive = source
        .file_name()
        .map(|n| n.to_string_lossy().to_lowercase() == clean_name.to_lowercase())
        .unwrap_or(false);
    if target.exists() && !same_case_insensitive {
        return Err("A file or folder with that name already exists.".into());
    }
    std::fs::rename(&source, &target).map_err(|err| {
        if err.kind() == std::io::ErrorKind::PermissionDenied {
            "Permission denied (protected folder). Enable Administrator Mode in Settings to edit Public Desktop items without prompts.".to_string()
        } else {
            err.to_string()
        }
    })?;
    Ok(target.display().to_string())
}

#[tauri::command]
async fn rename_entry(path: String, new_name: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || rename_entry_sync(path, new_name))
        .await
        .map_err(|err| err.to_string())?
}

fn create_file_sync(parent: String, name: String) -> Result<String, String> {
    let parent_path = PathBuf::from(parent.trim());
    if !parent_path.is_dir() {
        return Err("Parent folder does not exist.".into());
    }
    let clean_name = validate_entry_name(&name)?;
    let target = parent_path.join(&clean_name);
    if target.exists() {
        return Err("A file or folder with that name already exists.".into());
    }
    std::fs::File::create(&target).map_err(|err| err.to_string())?;
    Ok(target.display().to_string())
}

#[tauri::command]
async fn create_file(parent: String, name: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || create_file_sync(parent, name))
        .await
        .map_err(|err| err.to_string())?
}

#[derive(Serialize)]
struct RecycleBinInfo {
    items: u64,
    bytes: u64,
    icon: Option<String>,
}

#[cfg(windows)]
fn extract_recycle_bin_icon_data_url(full: bool) -> Option<String> {
    use windows_sys::core::GUID;
    use windows_sys::Win32::UI::Controls::{ImageList_GetIcon, ILD_TRANSPARENT};
    use windows_sys::Win32::UI::Shell::{
        SHGetImageList, SHGetStockIconInfo, SHGSI_ICON, SHGSI_LARGEICON, SHGSI_SYSICONINDEX,
        SHIL_EXTRALARGE, SHIL_JUMBO, SHSTOCKICONINFO, SIID_RECYCLER, SIID_RECYCLERFULL,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::DestroyIcon;

    const IID_IIMAGE_LIST: GUID = GUID {
        data1: 0x46EB5926,
        data2: 0x582E,
        data3: 0x4017,
        data4: [0x9F, 0xDF, 0xE8, 0x99, 0x8D, 0xAA, 0x09, 0x50],
    };

    let siid = if full { SIID_RECYCLERFULL } else { SIID_RECYCLER };
    unsafe {
        let mut sii: SHSTOCKICONINFO = std::mem::zeroed();
        sii.cbSize = std::mem::size_of::<SHSTOCKICONINFO>() as u32;
        if SHGetStockIconInfo(siid, SHGSI_SYSICONINDEX, &mut sii) == 0 {
            let mut himl: *mut core::ffi::c_void = std::ptr::null_mut();
            if SHGetImageList(SHIL_JUMBO as i32, &IID_IIMAGE_LIST, &mut himl) == 0 && !himl.is_null() {
                let hicon = ImageList_GetIcon(himl as _, sii.iSysImageIndex, ILD_TRANSPARENT);
                release_com_unknown(himl);
                if !hicon.is_null() {
                    let parsed = hicon_to_rgba(hicon);
                    let _ = DestroyIcon(hicon);
                    if let Some((rgba, w, h)) = parsed {
                        if rgba_has_visible_pixel(&rgba) && jumbo_icon_has_full_canvas(&rgba, w, h) {
                            return encode_rgba_png_data_url(&rgba, w, h).ok();
                        }
                    }
                }
            }
            let mut himl_xl: *mut core::ffi::c_void = std::ptr::null_mut();
            if SHGetImageList(SHIL_EXTRALARGE as i32, &IID_IIMAGE_LIST, &mut himl_xl) == 0 && !himl_xl.is_null() {
                let hicon = ImageList_GetIcon(himl_xl as _, sii.iSysImageIndex, ILD_TRANSPARENT);
                release_com_unknown(himl_xl);
                if !hicon.is_null() {
                    let parsed = hicon_to_rgba(hicon);
                    let _ = DestroyIcon(hicon);
                    if let Some((rgba, w, h)) = parsed {
                        if rgba_has_visible_pixel(&rgba) {
                            return encode_rgba_png_data_url(&rgba, w, h).ok();
                        }
                    }
                }
            }
        }
        let mut sii_fb: SHSTOCKICONINFO = std::mem::zeroed();
        sii_fb.cbSize = std::mem::size_of::<SHSTOCKICONINFO>() as u32;
        if SHGetStockIconInfo(siid, SHGSI_ICON | SHGSI_LARGEICON, &mut sii_fb) == 0 && !sii_fb.hIcon.is_null() {
            let parsed = hicon_to_rgba(sii_fb.hIcon);
            let _ = DestroyIcon(sii_fb.hIcon);
            if let Some((rgba, w, h)) = parsed {
                if rgba_has_visible_pixel(&rgba) {
                    return encode_rgba_png_data_url(&rgba, w, h).ok();
                }
            }
        }
    }
    None
}

#[tauri::command]
async fn get_recycle_bin_info(app: tauri::AppHandle) -> Result<RecycleBinInfo, String> {
    #[cfg(windows)]
    {
        let (items, bytes) = tauri::async_runtime::spawn_blocking(|| {
            use windows_sys::Win32::UI::Shell::{SHQueryRecycleBinW, SHQUERYRBINFO};
            let mut info: SHQUERYRBINFO = unsafe { std::mem::zeroed() };
            info.cbSize = std::mem::size_of::<SHQUERYRBINFO>() as u32;
            let hr = unsafe { SHQueryRecycleBinW(std::ptr::null(), &mut info) };
            if hr == 0 {
                (info.i64NumItems.max(0) as u64, info.i64Size.max(0) as u64)
            } else {
                (0, 0)
            }
        })
        .await
        .map_err(|e| e.to_string())?;

        let full = items > 0;
        let cache_key = if full {
            "__stock_recycle_full__"
        } else {
            "__stock_recycle_empty__"
        };
        let cached = {
            let cache = app.state::<IconCacheState>();
            cache.0.lock().ok().and_then(|g| g.get(cache_key).cloned())
        };
        let icon = match cached {
            Some(url) => Some(url),
            None => {
                let extracted = tauri::async_runtime::spawn_blocking(move || {
                    let _com = ComGuard::new();
                    extract_recycle_bin_icon_data_url(full)
                })
                .await
                .map_err(|e| e.to_string())?;
                if let Some(ref url) = extracted {
                    if let Ok(mut g) = app.state::<IconCacheState>().0.lock() {
                        insert_icon_cache(&mut g, cache_key.to_string(), url.clone());
                    }
                }
                extracted
            }
        };
        Ok(RecycleBinInfo { items, bytes, icon })
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        Ok(RecycleBinInfo { items: 0, bytes: 0, icon: None })
    }
}

#[tauri::command]
fn open_recycle_bin() -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg("shell:RecycleBinFolder")
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("Recycle Bin opens when Canopy runs on Windows.".into())
    }
}

#[tauri::command]
async fn empty_recycle_bin() -> Result<bool, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(|| {
            use windows_sys::Win32::UI::Shell::SHEmptyRecycleBinW;
            // dwFlags = 0 so Windows ALWAYS shows its native confirmation prompt before permanently deleting
            let hr = unsafe { SHEmptyRecycleBinW(std::ptr::null_mut(), std::ptr::null(), 0) };
            // 0 = S_OK, 0x8000FFFF (E_UNEXPECTED) when already empty or cancelled, 0x800704C7 = ERROR_CANCELLED
            if hr == 0 {
                Ok(true)
            } else if hr == -2147418113 || hr == -2147023673 {
                Ok(false)
            } else {
                Err(format!("Could not empty Recycle Bin (code {hr:#X})."))
            }
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        Err("Recycle Bin works when Canopy runs on Windows.".into())
    }
}

#[tauri::command]
async fn recycle_entries(paths: Vec<String>) -> Result<usize, String> {
    let valid: Vec<String> = paths
        .into_iter()
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty() && Path::new(p).exists())
        .collect();
    if valid.is_empty() {
        return Ok(0);
    }
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || {
            use std::ffi::OsStr;
            use std::os::windows::ffi::OsStrExt;
            use windows_sys::Win32::UI::Shell::{
                SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FO_DELETE,
                SHFILEOPSTRUCTW,
            };
            let count = valid.len();
            let mut from_wide: Vec<u16> = Vec::new();
            for p in &valid {
                from_wide.extend(OsStr::new(p).encode_wide());
                from_wide.push(0);
            }
            from_wide.push(0); // double null-terminated
            let mut op: SHFILEOPSTRUCTW = unsafe { std::mem::zeroed() };
            op.wFunc = FO_DELETE;
            op.pFrom = from_wide.as_ptr();
            // Omit FOF_SILENT so Windows shows a native UAC prompt if deleting a protected Public Desktop item
            op.fFlags = (FOF_ALLOWUNDO | FOF_NOCONFIRMATION) as u16;
            let rc = unsafe { SHFileOperationW(&mut op) };
            if rc != 0 {
                return Err(format!("Windows could not move items to the Recycle Bin (code {rc})."));
            }
            Ok(count)
        })
        .await
        .map_err(|err| err.to_string())?
    }
    #[cfg(not(windows))]
    {
        Err("Sending items to the Recycle Bin works when Canopy runs on Windows.".into())
    }
}

fn unique_dest_path(dest_dir: &Path, src: &Path) -> PathBuf {
    let file_name = src.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let candidate = dest_dir.join(&file_name);
    if !candidate.exists() {
        return candidate;
    }
    let is_dir = src.is_dir();
    let (stem, ext) = if is_dir {
        (file_name.clone(), String::new())
    } else if let Some(dot) = file_name.rfind('.') {
        if dot > 0 {
            (file_name[..dot].to_string(), file_name[dot..].to_string())
        } else {
            (file_name.clone(), String::new())
        }
    } else {
        (file_name.clone(), String::new())
    };
    for i in 2..1000 {
        let next = dest_dir.join(format!("{stem} ({i}){ext}"));
        if !next.exists() {
            return next;
        }
    }
    dest_dir.join(format!("{stem} - Copy{ext}"))
}

fn copy_dir_recursive(from: &Path, to: &Path) -> Result<(), String> {
    std::fs::create_dir_all(to).map_err(|e| e.to_string())?;
    for entry in std::fs::read_dir(from).map_err(|e| e.to_string())?.flatten() {
        let p = entry.path();
        let target = to.join(entry.file_name());
        if p.is_dir() {
            copy_dir_recursive(&p, &target)?;
        } else {
            std::fs::copy(&p, &target).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn paste_disk_entries_sync(sources: Vec<String>, dest_dir: String, mode: String) -> Result<usize, String> {
    let dest = PathBuf::from(dest_dir.trim());
    if !dest.is_dir() {
        return Err("Destination folder does not exist.".into());
    }
    let dest_canon = std::fs::canonicalize(&dest).unwrap_or_else(|_| dest.clone());
    let is_cut = mode == "cut" || mode == "move";
    let mut done = 0usize;

    for raw in sources.into_iter().take(200) {
        let src = PathBuf::from(raw.trim());
        if !src.exists() {
            continue;
        }
        let src_canon = std::fs::canonicalize(&src).unwrap_or_else(|_| src.clone());
        if src.is_dir() && (dest_canon == src_canon || dest_canon.starts_with(&src_canon)) {
            return Err("Cannot move or copy a folder inside itself.".into());
        }
        if is_cut && src.parent().and_then(|p| std::fs::canonicalize(p).ok()).as_ref() == Some(&dest_canon) {
            continue; // Already in destination folder
        }
        let target = unique_dest_path(&dest, &src);
        if is_cut {
            if std::fs::rename(&src, &target).is_err() {
                let map_perm = |e: std::io::Error| {
                    if e.kind() == std::io::ErrorKind::PermissionDenied {
                        "Permission denied (protected folder). Enable Administrator Mode in Settings to edit Public Desktop items without prompts.".to_string()
                    } else {
                        e.to_string()
                    }
                };
                if src.is_dir() {
                    copy_dir_recursive(&src, &target)?;
                    std::fs::remove_dir_all(&src).map_err(map_perm)?;
                } else {
                    std::fs::copy(&src, &target).map_err(map_perm)?;
                    std::fs::remove_file(&src).map_err(map_perm)?;
                }
            }
        } else if src.is_dir() {
            copy_dir_recursive(&src, &target)?;
        } else {
            std::fs::copy(&src, &target).map_err(|e| {
                if e.kind() == std::io::ErrorKind::PermissionDenied {
                    "Permission denied (protected folder). Enable Administrator Mode in Settings to edit Public Desktop items without prompts.".to_string()
                } else {
                    e.to_string()
                }
            })?;
        }
        done += 1;
    }
    Ok(done)
}

#[tauri::command]
async fn paste_disk_entries(sources: Vec<String>, dest_dir: String, mode: String) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || paste_disk_entries_sync(sources, dest_dir, mode))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
fn open_windows_shell_action(action: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let mut cmd = std::process::Command::new("explorer.exe");
        match action.trim() {
            "display" => {
                cmd.arg("ms-settings:display");
            }
            "personalize" => {
                cmd.arg("ms-settings:personalization");
            }
            "terminal" => {
                std::process::Command::new("wt.exe")
                    .spawn()
                    .map_err(|e| e.to_string())?;
                return Ok(());
            }
            "desktop-explorer" => {
                let desk = dirs::desktop_dir().ok_or_else(|| "Could not find Desktop folder.".to_string())?;
                cmd.arg(desk);
            }
            _ => return Err("Unknown Windows shell action.".into()),
        }
        cmd.spawn().map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = action;
        Err("Windows settings open when Canopy runs on Windows.".into())
    }
}

fn read_folder_sync(path: String) -> Result<Vec<DiskEntry>, String> {
    let dir = std::fs::read_dir(&path).map_err(|err| err.to_string())?;
    let mut out = Vec::new();
    for entry in dir.flatten().take(2000) {
        let meta = match entry.metadata() {
            Ok(meta) => meta,
            Err(_) => continue,
        };
        let mtime = meta
            .modified()
            .ok()
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|duration| duration.as_secs())
            .unwrap_or(0);
        out.push(DiskEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            kind: if meta.is_dir() { "dir" } else { "file" }.into(),
            size: if meta.is_file() { meta.len() } else { 0 },
            mtime,
        });
    }
    out.sort_by(|left, right| {
        let left_kind = if left.kind == "dir" { 0 } else { 1 };
        let right_kind = if right.kind == "dir" { 0 } else { 1 };
        left_kind
            .cmp(&right_kind)
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
    Ok(out)
}

#[tauri::command]
async fn read_folder(path: String) -> Result<Vec<DiskEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || read_folder_sync(path))
        .await
        .map_err(|err| err.to_string())?
}

#[derive(Serialize)]
struct ScanEntry {
    name: String,
    rel: String,
    size: u64,
    mtime: u64,
}

fn walk_files(root: &Path, dir: &Path, recursive: bool, out: &mut Vec<ScanEntry>, seen: &mut HashSet<PathBuf>) {
    let key = std::fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
    if !seen.insert(key) {
        return;
    }
    if out.len() >= 4000 {
        return;
    }
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        if out.len() >= 4000 {
            return;
        }
        let meta = match entry.metadata() {
            Ok(meta) => meta,
            Err(_) => continue,
        };
        if meta.is_dir() {
            if recursive {
                walk_files(root, &entry.path(), true, out, seen);
            }
            continue;
        }
        if !meta.is_file() {
            continue;
        }
        let rel = entry
            .path()
            .strip_prefix(root)
            .unwrap_or(entry.path().as_path())
            .to_string_lossy()
            .replace('\\', "/");
        let mtime = meta
            .modified()
            .ok()
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|duration| duration.as_secs())
            .unwrap_or(0);
        out.push(ScanEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            rel,
            size: meta.len(),
            mtime,
        });
    }
}

fn scan_folder_sync(path: String, recursive: bool) -> Result<Vec<ScanEntry>, String> {
    let root = PathBuf::from(path.trim());
    if !root.is_dir() {
        return Err("Not a folder.".into());
    }
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    walk_files(&root, &root, recursive, &mut out, &mut seen);
    out.sort_by(|left, right| left.rel.to_lowercase().cmp(&right.rel.to_lowercase()));
    Ok(out)
}

#[tauri::command]
async fn scan_folder(path: String, recursive: bool) -> Result<Vec<ScanEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || scan_folder_sync(path, recursive))
        .await
        .map_err(|err| err.to_string())?
}

#[derive(Serialize)]
struct HashRow {
    path: String,
    hash: String,
    size: u64,
    error: String,
}

fn hash_files_sync(paths: Vec<String>) -> Vec<HashRow> {
    paths
        .into_iter()
        .take(80)
        .map(|path| {
            let file_path = PathBuf::from(&path);
            let meta = match std::fs::metadata(&file_path) {
                Ok(meta) if meta.is_file() => meta,
                Ok(_) => {
                    return HashRow { path, hash: String::new(), size: 0, error: "Not a file.".into() };
                }
                Err(err) => {
                    return HashRow { path, hash: String::new(), size: 0, error: err.to_string() };
                }
            };
            if meta.len() > 200_000_000 {
                return HashRow { path, hash: String::new(), size: meta.len(), error: "Too large to hash.".into() };
            }
            let mut file = match std::fs::File::open(&file_path) {
                Ok(file) => file,
                Err(err) => return HashRow { path, hash: String::new(), size: meta.len(), error: err.to_string() },
            };
            let mut hasher = Sha256::new();
            let mut buf = [0_u8; 64 * 1024];
            loop {
                match file.read(&mut buf) {
                    Ok(0) => break,
                    Ok(count) => hasher.update(&buf[..count]),
                    Err(err) => {
                        return HashRow { path, hash: String::new(), size: meta.len(), error: err.to_string() };
                    }
                }
            }
            HashRow {
                path,
                hash: hex_encode(hasher.finalize().as_slice()),
                size: meta.len(),
                error: String::new(),
            }
        })
        .collect()
}

#[tauri::command]
async fn hash_files(paths: Vec<String>) -> Result<Vec<HashRow>, String> {
    tauri::async_runtime::spawn_blocking(move || hash_files_sync(paths))
        .await
        .map_err(|err| err.to_string())
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0xf) as usize] as char);
    }
    out
}

#[derive(Deserialize)]
struct TransferOp {
    from: String,
    to: String,
    mode: String,
}

#[derive(Serialize)]
struct TransferRow {
    from: String,
    to: String,
    ok: bool,
    error: String,
}

fn fail(op: &TransferOp, error: String) -> TransferRow {
    TransferRow { from: op.from.clone(), to: op.to.clone(), ok: false, error }
}

fn ok_row(op: &TransferOp) -> TransferRow {
    TransferRow { from: op.from.clone(), to: op.to.clone(), ok: true, error: String::new() }
}

fn same_len(from: &Path, to: &Path) -> bool {
    match (std::fs::metadata(from), std::fs::metadata(to)) {
        (Ok(left), Ok(right)) => left.len() == right.len(),
        _ => false,
    }
}

fn move_with_fallback(from: &Path, to: &Path) -> Result<(), String> {
    match std::fs::rename(from, to) {
        Ok(()) => {
            if to.is_file() {
                Ok(())
            } else {
                Err("Move did not land.".into())
            }
        }
        Err(_) => {
            std::fs::copy(from, to).map_err(|err| err.to_string())?;
            if !same_len(from, to) {
                let _ = std::fs::remove_file(to);
                return Err("Copy did not match the source.".into());
            }
            std::fs::remove_file(from).map_err(|err| err.to_string())?;
            Ok(())
        }
    }
}

fn transfer_one(op: &TransferOp) -> TransferRow {
    let from = PathBuf::from(op.from.trim());
    let to = PathBuf::from(op.to.trim());
    if op.from.trim().is_empty() || op.to.trim().is_empty() || from == to {
        return fail(op, "Choose a different destination.".into());
    }
    if !from.is_file() {
        return fail(op, "Missing source.".into());
    }
    if to.exists() {
        return fail(op, "Destination already has this name.".into());
    }
    if let Some(parent) = to.parent() {
        if let Err(err) = std::fs::create_dir_all(parent) {
            return fail(op, err.to_string());
        }
    }
    if op.mode == "copy" {
        if let Err(err) = std::fs::copy(&from, &to) {
            return fail(op, err.to_string());
        }
        if !same_len(&from, &to) {
            let _ = std::fs::remove_file(&to);
            return fail(op, "Copy did not match the source.".into());
        }
        return ok_row(op);
    }
    match move_with_fallback(&from, &to) {
        Ok(()) => ok_row(op),
        Err(err) => fail(op, err),
    }
}

fn undo_one(op: &TransferOp) -> TransferRow {
    let from = PathBuf::from(op.from.trim());
    let to = PathBuf::from(op.to.trim());
    if op.mode == "copy" {
        if from.is_file() && to.is_file() && same_len(&from, &to) {
            return match std::fs::remove_file(&to) {
                Ok(()) => ok_row(op),
                Err(err) => fail(op, err.to_string()),
            };
        }
        return fail(op, "Left the copy in place.".into());
    }
    if to.is_file() && !from.exists() {
        if let Some(parent) = from.parent() {
            if let Err(err) = std::fs::create_dir_all(parent) {
                return fail(op, err.to_string());
            }
        }
        return match move_with_fallback(&to, &from) {
            Ok(()) => ok_row(op),
            Err(err) => fail(op, err),
        };
    }
    fail(op, "Could not put the file back.".into())
}

#[tauri::command]
async fn transfer_files(ops: Vec<TransferOp>) -> Result<Vec<TransferRow>, String> {
    tauri::async_runtime::spawn_blocking(move || ops.iter().take(500).map(transfer_one).collect())
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn undo_transfers(ops: Vec<TransferOp>) -> Result<Vec<TransferRow>, String> {
    tauri::async_runtime::spawn_blocking(move || ops.iter().take(500).map(undo_one).collect())
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    let target = PathBuf::from(path.trim());
    if !target.exists() {
        return Err("That file or folder no longer exists.".into());
    }
    #[cfg(windows)]
    {
        shell_execute_open(&target.display().to_string(), "open")
    }
    #[cfg(not(windows))]
    {
        Err("Opening files works when Canopy runs on Windows.".into())
    }
}

#[cfg(windows)]
fn reveal_with_shell_api(path: &Path) -> Result<(), String> {
    use windows::core::HSTRING;
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{SHOpenFolderAndSelectItems, SHParseDisplayName};

    let _com = ComGuard::new();
    let hpath = HSTRING::from(path.as_os_str());
    unsafe {
        let mut pidl = std::ptr::null_mut();
        SHParseDisplayName(&hpath, None, &mut pidl, 0, None)
            .map_err(|e| format!("SHParseDisplayName failed: {e}"))?;
        let hr = SHOpenFolderAndSelectItems(pidl, None, 0);
        CoTaskMemFree(Some(pidl as *const core::ffi::c_void));
        hr.map_err(|e| format!("SHOpenFolderAndSelectItems failed: {e}"))
    }
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    let target = PathBuf::from(path.trim());
    if !target.exists() {
        return Err("That file or folder no longer exists.".into());
    }
    #[cfg(windows)]
    {
        if target.is_file() {
            if reveal_with_shell_api(&target).is_ok() {
                return Ok(());
            }
            let mut cmd = std::process::Command::new("explorer.exe");
            cmd.arg(format!("/select,\"{}\"", target.display()));
            cmd.spawn().map_err(|err| err.to_string())?;
            return Ok(());
        }
        shell_execute_open(&target.display().to_string(), "open")
    }
    #[cfg(not(windows))]
    {
        Err("File Explorer opens when Canopy runs on Windows.".into())
    }
}

pub(crate) fn open_file_properties_dialog(path: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() || !Path::new(trimmed).exists() {
        return Err("That file or folder no longer exists.".into());
    }
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_INVOKEIDLIST, SHELLEXECUTEINFOW};
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOW;

        let verb: Vec<u16> = "properties\0".encode_utf16().collect();
        let file: Vec<u16> = OsStr::new(trimmed).encode_wide().chain(std::iter::once(0)).collect();
        let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
        info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
        info.fMask = SEE_MASK_INVOKEIDLIST;
        info.lpVerb = verb.as_ptr();
        info.lpFile = file.as_ptr();
        info.nShow = SW_SHOW;
        let ok = unsafe { ShellExecuteExW(&mut info) };
        if ok == 0 {
            return Err("Could not open Windows Properties dialog.".into());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("Properties dialog opens when Canopy runs on Windows.".into())
    }
}

#[tauri::command]
fn show_file_properties(path: String) -> Result<(), String> {
    open_file_properties_dialog(path)
}

#[tauri::command]
fn run_as_admin(target: String) -> Result<(), String> {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return Err("Missing target to launch.".into());
    }
    #[cfg(windows)]
    {
        if !is_allowed_windows_app_target(trimmed) {
            return Err("Target path does not exist.".into());
        }
        let resolved = resolve_windows_launch_target(trimmed);
        shell_execute_open(&resolved, "runas")
    }
    #[cfg(not(windows))]
    {
        Err("Run as Administrator works when Canopy runs on Windows.".into())
    }
}

#[tauri::command]
fn is_elevated() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
        use windows_sys::Win32::Security::{
            GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
        };
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
        unsafe {
            let mut token: HANDLE = std::ptr::null_mut();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
                return false;
            }
            let mut elev: TOKEN_ELEVATION = std::mem::zeroed();
            let mut ret_len = 0u32;
            let ok = GetTokenInformation(
                token,
                TokenElevation,
                &mut elev as *mut TOKEN_ELEVATION as *mut core::ffi::c_void,
                std::mem::size_of::<TOKEN_ELEVATION>() as u32,
                &mut ret_len,
            );
            let _ = CloseHandle(token);
            ok != 0 && elev.TokenIsElevated != 0
        }
    }
    #[cfg(not(windows))]
    {
        false
    }
}

#[tauri::command]
fn watch_folders(
    app: tauri::AppHandle,
    state: tauri::State<'_, WatcherState>,
    paths: Vec<String>,
) -> Result<(), String> {
    let mut guard = state.watcher.lock().map_err(|_| "Watcher lock poisoned.".to_string())?;
    *guard = None;
    let gen = state.generation.fetch_add(1, Ordering::SeqCst) + 1;

    let folders: Vec<PathBuf> = paths
        .into_iter()
        .map(|path| PathBuf::from(path.trim()))
        .filter(|path| path.is_dir())
        .collect();
    if folders.is_empty() {
        return Ok(());
    }

    let handle = app.clone();
    let generation = state.generation.clone();
    let pending = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let pending_tx = pending.clone();
    let emit_scheduled = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let emit_flag = emit_scheduled.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if generation.load(Ordering::Relaxed) != gen {
            return;
        }
        if let Ok(event) = res {
            if !event.kind.is_access() {
                DISK_DIRTY.store(true, Ordering::Relaxed);
                pending_tx.store(true, Ordering::Relaxed);
                if !emit_flag.swap(true, Ordering::AcqRel) {
                    let h = handle.clone();
                    let p = pending_tx.clone();
                    let f = emit_flag.clone();
                    let g = generation.clone();
                    std::thread::spawn(move || {
                        loop {
                            p.store(false, Ordering::Relaxed);
                            std::thread::sleep(std::time::Duration::from_millis(350));
                            if g.load(Ordering::Relaxed) != gen {
                                f.store(false, Ordering::Release);
                                return;
                            }
                            if !p.load(Ordering::Relaxed) {
                                break;
                            }
                        }
                        f.store(false, Ordering::Release);
                        let _ = h.emit("canopy:disk-dirty", ());
                    });
                }
            }
        }
    })
    .map_err(|err| err.to_string())?;

    for folder in folders {
        let _ = watcher.watch(&folder, RecursiveMode::Recursive);
    }
    *guard = Some(watcher);
    Ok(())
}

#[tauri::command]
fn disk_dirty() -> bool {
    DISK_DIRTY.swap(false, Ordering::Relaxed)
}

#[cfg(test)]
fn fnv1a_update(hash: &mut u64, bytes: &[u8]) {
    for &b in bytes {
        *hash ^= b as u64;
        *hash = hash.wrapping_mul(0x100000001b3);
    }
}

#[cfg(test)]
fn folder_stamp(paths: &[PathBuf]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    let mut seen = 0_u64;
    let mut visited = HashSet::new();
    let mut records: Vec<(String, u64, u64)> = Vec::new();
    for root in paths {
        let mut stack = vec![root.clone()];
        while let Some(dir) = stack.pop() {
            let key = std::fs::canonicalize(&dir).unwrap_or_else(|_| dir.clone());
            if !visited.insert(key) {
                continue;
            }
            let entries = match std::fs::read_dir(&dir) {
                Ok(entries) => entries,
                Err(_) => continue,
            };
            for entry in entries.flatten() {
                if seen > 4000 {
                    break;
                }
                seen += 1;
                let meta = match entry.metadata() {
                    Ok(meta) => meta,
                    Err(_) => continue,
                };
                if meta.is_dir() {
                    stack.push(entry.path());
                    continue;
                }
                let mtime = meta
                    .modified()
                    .ok()
                    .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|duration| duration.as_secs())
                    .unwrap_or(0);
                let rel = entry
                    .path()
                    .strip_prefix(root)
                    .unwrap_or(entry.path().as_path())
                    .to_string_lossy()
                    .replace('\\', "/");
                records.push((rel, meta.len(), mtime));
            }
        }
    }
    records.sort();
    for (rel, len, mtime) in records {
        fnv1a_update(&mut hash, rel.as_bytes());
        fnv1a_update(&mut hash, &len.to_le_bytes());
        fnv1a_update(&mut hash, &mtime.to_le_bytes());
    }
    hash
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn main() {
    if !acquire_single_instance() {
        return;
    }
    #[cfg(windows)]
    shell_menu::enable_dark_context_menus();
    tauri::Builder::default()
        .manage(WatcherState {
            watcher: Mutex::new(None),
            generation: std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0)),
        })
        .manage(WallpaperWatcherState(Mutex::new(None)))
        .manage(IconCacheState(Mutex::new(HashMap::new())))
        .manage(HotkeyState {
            desired: Mutex::new("Alt+Shift+Space".into()),
            #[cfg(windows)]
            thread_id: std::sync::atomic::AtomicU32::new(0),
        })
        .setup(|app| {
            #[cfg(windows)]
            {
                start_hotkey_thread(app.handle().clone());
                start_win_d_watcher_thread();
                start_wallpaper_watcher(app.handle().clone());
            }
            let show_i = MenuItem::with_id(app, "show", "Open Canopy Manager", true, None::<&str>)?;
            let new_app_i = MenuItem::with_id(app, "new-apps", "New App Fence", true, None::<&str>)?;
            let new_folder_i = MenuItem::with_id(app, "new-folder", "New Folder Fence", true, None::<&str>)?;
            let peek_i = MenuItem::with_id(app, "peek", "Peek fences", true, None::<&str>)?;
            let toggle_i = MenuItem::with_id(app, "toggle-panels", "Hide / Show fences", true, None::<&str>)?;
            let win_icons_i = MenuItem::with_id(app, "toggle-win-icons", "Toggle Windows desktop icons", true, None::<&str>)?;
            let guide_i = MenuItem::with_id(app, "guide", "How to Use Canopy", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit Canopy", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &new_app_i, &new_folder_i, &peek_i, &toggle_i, &win_icons_i, &guide_i, &quit_i])?;

            let mut tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Canopy — Desktop Fences")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "new-apps" => {
                        let _ = app.emit_to("main", "canopy:new-apps-fence", ());
                    }
                    "new-folder" => {
                        let _ = app.emit_to("main", "canopy:new-folder-fence", ());
                    }
                    "peek" => {
                        let _ = app.emit_to("main", "canopy:peek", ());
                    }
                    "toggle-panels" => {
                        let _ = app.emit_to("main", "canopy:toggle-panels", ());
                    }
                    "toggle-win-icons" => {
                        let _ = app.emit_to("main", "canopy:toggle-win-icons", ());
                    }
                    "guide" => {
                        show_main_window(app);
                        let _ = app.emit_to("main", "canopy:open-guide", ());
                    }
                    "quit" => {
                        let handle = app.clone();
                        std::thread::spawn(move || {
                            shutdown_canopy(&handle);
                        });
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            let label = window.label().to_string();
            let is_board = label.starts_with("board-");
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    if is_board {
                        if !SHUTTING_DOWN.load(Ordering::Acquire) {
                            api.prevent_close();
                        }
                    } else {
                        api.prevent_close();
                        if MINIMIZE_TO_TRAY.load(Ordering::Relaxed) {
                            let _ = window.hide();
                        } else {
                            let handle = window.app_handle().clone();
                            std::thread::spawn(move || {
                                shutdown_canopy(&handle);
                            });
                        }
                    }
                }
                WindowEvent::Destroyed if is_board => {
                    #[cfg(windows)]
                    if let Ok(hwnd) = window.hwnd() {
                        unregister_board_hwnd(hwnd.0 as isize);
                    }
                }
                WindowEvent::Focused(true) if is_board => {
                    if !PEEK_ACTIVE.load(Ordering::Relaxed) {
                        if let Some(win) = window.app_handle().get_webview_window(&label) {
                            pin_window_above_desktop(&win);
                        }
                    }
                }
                WindowEvent::Moved(pos) if is_board => {
                    if pos.x < -10000 || pos.y < -10000 {
                        if let Some(win) = window.app_handle().get_webview_window(&label) {
                            let _ = win.unminimize();
                            pin_window_above_desktop(&win);
                        }
                    }
                }
                WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, position }) => {
                    let path_strings: Vec<String> = paths.into_iter().map(|p| p.display().to_string()).collect();
                    let scale = window.scale_factor().unwrap_or(1.0);
                    let payload = OsDropPayload {
                        paths: path_strings,
                        x: position.x / scale,
                        y: position.y / scale,
                    };
                    let _ = window.emit("canopy:os-drop", payload);
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            set_auto_start,
            auto_start_enabled,
            set_minimize_to_tray,
            get_windows_folders,
            list_monitors,
            pick_folder,
            read_folder,
            scan_folder,
            hash_files,
            transfer_files,
            undo_transfers,
            create_folder,
            create_file,
            rename_entry,
            recycle_entries,
            paste_disk_entries,
            open_windows_shell_action,
            watch_folders,
            disk_dirty,
            open_path,
            reveal_in_explorer,
            show_file_properties,
            run_as_admin,
            get_windows_wallpaper,
            is_elevated,
            sync_desktop_boards,
            close_desktop_panels,
            broadcast_state_sync,
            launch_app,
            pick_app_file,
            pick_app_files,
            list_installed_apps,
            set_peek_hotkey,
            list_desktop_entries,
            get_file_icons,
            stat_entries,
            set_windows_desktop_icons_hidden,
            windows_desktop_icons_hidden,
            open_main_window,
            quit_app,
            hide_main_window,
            relaunch_as_admin,
            set_admin_startup_mode,
            get_recycle_bin_info,
            open_recycle_bin,
            empty_recycle_bin,
            load_workspace_file,
            save_workspace_file,
            shell_menu::show_shell_context_menu
        ])
        .build(tauri::generate_context!())
        .expect("error while running Canopy")
        .run(|_app_handle, event| {
            if let RunEvent::Exit = event {
                restore_desktop_icons_if_hidden();
                #[cfg(windows)]
                release_single_instance_mutex();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{create_folder_sync, folder_stamp, rename_entry_sync, transfer_one, undo_one, TransferOp};

    fn op(from: &std::path::Path, to: &std::path::Path, mode: &str) -> TransferOp {
        TransferOp {
            from: from.display().to_string(),
            to: to.display().to_string(),
            mode: mode.into(),
        }
    }

    #[test]
    fn copy_checks_the_landing_and_will_not_overwrite() {
        let dir = std::env::temp_dir().join(format!("canopy-copy-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let from = dir.join("a.txt");
        let to = dir.join("nested").join("b.txt");
        std::fs::write(&from, b"hello").unwrap();
        let copied = transfer_one(&op(&from, &to, "copy"));
        assert!(copied.ok, "{}", copied.error);
        assert_eq!(std::fs::read(&to).unwrap(), b"hello");
        assert!(from.is_file());
        let blocked = transfer_one(&op(&from, &to, "copy"));
        assert!(!blocked.ok);
        let undone = undo_one(&op(&from, &to, "copy"));
        assert!(undone.ok, "{}", undone.error);
        assert!(!to.exists());
        assert!(from.is_file());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn move_puts_the_file_back() {
        let dir = std::env::temp_dir().join(format!("canopy-move-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let from = dir.join("a.txt");
        let to = dir.join("gone").join("b.txt");
        std::fs::write(&from, b"move-me").unwrap();
        let moved = transfer_one(&op(&from, &to, "move"));
        assert!(moved.ok, "{}", moved.error);
        assert!(!from.exists());
        assert_eq!(std::fs::read(&to).unwrap(), b"move-me");
        let undone = undo_one(&op(&from, &to, "move"));
        assert!(undone.ok, "{}", undone.error);
        assert_eq!(std::fs::read(&from).unwrap(), b"move-me");
        assert!(!to.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn folder_stamp_detects_renames() {
        let dir = std::env::temp_dir().join(format!("canopy-stamp-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let first = dir.join("alpha.txt");
        let second = dir.join("bravo.txt");
        std::fs::write(&first, b"same").unwrap();
        let before = folder_stamp(&[dir.clone()]);
        std::fs::rename(&first, &second).unwrap();
        let after = folder_stamp(&[dir.clone()]);
        assert_ne!(before, after);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn create_and_rename_validate_names_and_clashes() {
        let dir = std::env::temp_dir().join(format!("canopy-ops-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let parent = dir.display().to_string();

        assert!(create_folder_sync(parent.clone(), "..".into()).is_err());
        assert!(create_folder_sync(parent.clone(), "a/b".into()).is_err());
        assert!(create_folder_sync(parent.clone(), "   ".into()).is_err());

        let created = create_folder_sync(parent.clone(), "Projects".into()).unwrap();
        assert!(std::path::Path::new(&created).is_dir());
        assert!(create_folder_sync(parent.clone(), "Projects".into()).is_err());

        let renamed = rename_entry_sync(created, "Archive".into()).unwrap();
        assert!(std::path::Path::new(&renamed).is_dir());
        assert!(rename_entry_sync(renamed.clone(), "bad\\name".into()).is_err());

        let other = create_folder_sync(parent, "Other".into()).unwrap();
        assert!(rename_entry_sync(other, "Archive".into()).is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn scan_shortcuts_discovers_links_and_skips_uninstallers() {
        let dir = std::env::temp_dir().join(format!("canopy-apps-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let group = dir.join("Tools");
        std::fs::create_dir_all(&group).unwrap();
        std::fs::write(group.join("MyApp.lnk"), b"").unwrap();
        std::fs::write(group.join("WebLink.url"), b"").unwrap();
        std::fs::write(group.join("Uninstall MyApp.lnk"), b"").unwrap();
        std::fs::write(group.join("Readme.lnk"), b"").unwrap();
        std::fs::write(group.join("notes.txt"), b"").unwrap();

        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        super::scan_shortcuts_dir(&dir, 0, &mut out, &mut seen);
        let names: Vec<&str> = out.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names.len(), 2);
        assert!(names.contains(&"MyApp"));
        assert!(names.contains(&"WebLink"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parse_hotkey_parses_presets_and_off() {
        assert_eq!(super::parse_hotkey("Alt+Shift+Space"), Some((0x0001 | 0x0004 | 0x4000, 0x20)));
        assert_eq!(super::parse_hotkey("Ctrl+Alt+Space"), Some((0x0002 | 0x0001 | 0x4000, 0x20)));
        assert_eq!(super::parse_hotkey("Alt+Space"), Some((0x0001 | 0x4000, 0x20)));
        assert_eq!(super::parse_hotkey("Off"), None);
        assert_eq!(super::parse_hotkey("Unknown"), None);
    }

    #[test]
    fn rgba_from_bgra_applies_mask_when_alpha_is_zero() {
        // 2x1 legacy icon with alpha=0, mask byte 0b0100_0000 -> px 0 opaque, px 1 transparent
        let bgra = [10u8, 20, 30, 0, 40, 50, 60, 0];
        let mask = [0b0100_0000u8, 0, 0, 0];
        let rgba = super::rgba_from_bgra_and_mask(&bgra, 2, 1, Some(&mask));
        assert_eq!(rgba, vec![30, 20, 10, 255, 60, 50, 40, 0]);
        let url = super::encode_rgba_png_data_url(&rgba, 2, 1).unwrap();
        assert!(url.starts_with("data:image/png;base64,"));
    }

    #[test]
    fn scan_desktop_dir_separates_shortcuts_and_skips_desktop_ini() {
        let dir = std::env::temp_dir().join(format!("canopy-desktop-scan-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("Projects")).unwrap();
        std::fs::write(dir.join("desktop.ini"), b"hidden").unwrap();
        std::fs::write(dir.join("Canopy.lnk"), b"").unwrap();
        std::fs::write(dir.join("Steam.lnk"), b"").unwrap();
        std::fs::write(dir.join("report.pdf"), b"pdf").unwrap();

        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        super::scan_desktop_dir(&dir, false, &mut out, &mut seen);
        assert_eq!(out.len(), 3);
        assert!(out.iter().any(|e| e.kind == "shortcut" && e.name == "Steam"));
        assert!(out.iter().any(|e| e.kind == "dir" && e.name == "Projects"));
        assert!(out.iter().any(|e| e.kind == "file" && e.name == "report.pdf"));
        assert!(!out.iter().any(|e| e.name.to_lowercase().contains("canopy")));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn jumbo_icon_has_full_canvas_detects_padded_icons() {
        let mut padded = vec![0u8; 256 * 256 * 4];
        // Alpha only inside top-left 48x48 region
        padded[(10 * 256 + 10) * 4 + 3] = 255;
        assert!(!super::jumbo_icon_has_full_canvas(&padded, 256, 256));

        // Alpha at center (128, 128) -> real high-res jumbo icon
        padded[(128 * 256 + 128) * 4 + 3] = 255;
        assert!(super::jumbo_icon_has_full_canvas(&padded, 256, 256));
    }

    #[test]
    fn create_file_and_paste_entries_support_files_and_folders() {
        let dir = std::env::temp_dir().join(format!("canopy-paste-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let src = dir.join("src");
        let dst = dir.join("dst");
        std::fs::create_dir_all(src.join("Sub")).unwrap();
        std::fs::create_dir_all(&dst).unwrap();

        let created = super::create_file_sync(src.display().to_string(), "note.txt".into()).unwrap();
        assert!(std::path::Path::new(&created).is_file());
        std::fs::write(src.join("Sub").join("inner.txt"), b"hi").unwrap();

        // Copy file twice -> auto-renames second copy to "note (2).txt"
        let n1 = super::paste_disk_entries_sync(vec![created.clone()], dst.display().to_string(), "copy".into()).unwrap();
        let n2 = super::paste_disk_entries_sync(vec![created.clone()], dst.display().to_string(), "copy".into()).unwrap();
        assert_eq!(n1, 1);
        assert_eq!(n2, 1);
        assert!(dst.join("note.txt").is_file());
        assert!(dst.join("note (2).txt").is_file());

        // Move folder recursively
        let moved = super::paste_disk_entries_sync(vec![src.join("Sub").display().to_string()], dst.display().to_string(), "cut".into()).unwrap();
        assert_eq!(moved, 1);
        assert!(!src.join("Sub").exists());
        assert!(dst.join("Sub").join("inner.txt").is_file());

        // Cannot move folder into itself
        assert!(super::paste_disk_entries_sync(vec![dst.display().to_string()], dst.join("Sub").display().to_string(), "cut".into()).is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_windows_icon_path_and_alpha_check() {
        assert_eq!(super::resolve_windows_icon_path("https://example.com"), "https://example.com");
        assert_eq!(super::resolve_windows_icon_path(r"C:\Temp\app.exe"), r"C:\Temp\app.exe");
        let resolved_notepad = super::resolve_windows_icon_path("notepad.exe");
        assert!(!resolved_notepad.is_empty());
        assert!(resolved_notepad.to_lowercase().ends_with("notepad.exe"));

        let blank = vec![0u8; 4 * 4];
        assert!(!super::rgba_has_visible_pixel(&blank));
        let non_blank = vec![10u8, 20, 30, 255];
        assert!(super::rgba_has_visible_pixel(&non_blank));
    }

    #[cfg(windows)]
    #[test]
    fn resolve_windows_launch_target_covers_all_ten_tools() {
        let tools = [
            "explorer.exe",
            "wt.exe",
            "ms-settings:",
            "taskmgr.exe",
            "control.exe",
            "shell:RecycleBinFolder",
            "notepad.exe",
            "calc.exe",
            "snippingtool.exe",
            "mspaint.exe",
        ];
        for tool in tools {
            assert!(super::is_allowed_windows_app_target(tool), "Not allowed: {tool}");
            let resolved = super::resolve_windows_launch_target(tool);
            let is_scheme = resolved.starts_with("ms-settings:")
                || resolved.starts_with("ms-screenclip:")
                || resolved.starts_with("shell:");
            assert!(
                is_scheme || std::path::Path::new(&resolved).exists(),
                "Tool {tool} resolved to missing target: {resolved}"
            );
        }
    }

    #[test]
    fn allowed_windows_app_targets_cover_tools_and_schemes() {
        assert!(super::is_allowed_windows_app_target("taskmgr.exe"));
        assert!(super::is_allowed_windows_app_target("control.exe"));
        assert!(super::is_allowed_windows_app_target("snippingtool.exe"));
        assert!(super::is_allowed_windows_app_target("ms-screenclip:"));
        assert!(super::is_allowed_windows_app_target("shell:RecycleBinFolder"));
        assert!(!super::is_allowed_windows_app_target(""));
        assert!(!super::is_allowed_windows_app_target("definitely-missing-app-xyz.exe"));
    }

    #[test]
    fn windows_wallpaper_fit_maps_registry_styles() {
        assert_eq!(super::windows_wallpaper_fit("10", "1"), "tile");
        assert_eq!(super::windows_wallpaper_fit("6", "0"), "fit");
        assert_eq!(super::windows_wallpaper_fit("2", "0"), "stretch");
        assert_eq!(super::windows_wallpaper_fit("0", "0"), "center");
        assert_eq!(super::windows_wallpaper_fit("22", "0"), "span");
        assert_eq!(super::windows_wallpaper_fit("10", "0"), "fill");
    }

    #[test]
    fn parse_win_rgb_color_formats_hex() {
        assert_eq!(super::parse_win_rgb_color("0 120 215"), "#0078d7");
        assert_eq!(super::parse_win_rgb_color("255 255 255"), "#ffffff");
        assert_eq!(super::parse_win_rgb_color(""), "#10120e");
        assert_eq!(super::parse_win_rgb_color("bad input"), "#10120e");
    }

    #[test]
    fn wallpaper_mime_type_detects_jpeg_png_bmp_webp() {
        assert_eq!(super::wallpaper_mime_type(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(super::wallpaper_mime_type(&[0x89, 0x50, 0x4E, 0x47, 0x0D]), Some("image/png"));
        assert_eq!(super::wallpaper_mime_type(b"RIFF1234WEBPxxxx"), Some("image/webp"));
        assert_eq!(super::wallpaper_mime_type(b"BM1234"), Some("image/bmp"));
        assert_eq!(super::wallpaper_mime_type(b"unknown"), None);
    }

    #[cfg(windows)]
    #[test]
    fn extract_windows_icon_returns_real_png_for_notepad_and_windows_dir() {
        use windows_sys::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
        unsafe {
            let _ = CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32);
        }
        let exe_icon = super::extract_windows_icon_data_url(r"C:\Windows\notepad.exe");
        let dir_icon = super::extract_windows_icon_data_url(r"C:\Windows");
        unsafe {
            CoUninitialize();
        }
        assert!(exe_icon.as_deref().is_some_and(|u| u.starts_with("data:image/png;base64,")));
        assert!(dir_icon.as_deref().is_some_and(|u| u.starts_with("data:image/png;base64,")));
    }

    #[cfg(windows)]
    #[test]
    fn extract_recycle_bin_icons_return_real_pngs() {
        let empty = super::extract_recycle_bin_icon_data_url(false);
        assert!(empty.as_deref().is_some_and(|u| u.starts_with("data:image/png;base64,")));
        let full = super::extract_recycle_bin_icon_data_url(true);
        assert!(full.as_deref().is_some_and(|u| u.starts_with("data:image/png;base64,")));
    }

    #[test]
    fn insert_icon_cache_caps_entries() {
        let mut map = std::collections::HashMap::new();
        for i in 0..(super::MAX_ICON_CACHE_ENTRIES + 40) {
            super::insert_icon_cache(&mut map, format!("k-{i}"), format!("v-{i}"));
        }
        assert!(map.len() <= super::MAX_ICON_CACHE_ENTRIES);
        assert!(map.contains_key(&format!("k-{}", super::MAX_ICON_CACHE_ENTRIES + 39)));
    }

    #[test]
    fn stat_entries_sync_reads_file_and_dir_metadata() {
        let dir = std::env::temp_dir().join(format!("canopy-stat-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("hello.txt");
        std::fs::write(&file, b"1234567").unwrap();
        let stats = super::stat_entries_sync(vec![
            file.display().to_string(),
            dir.display().to_string(),
            "https://example.com".into(),
            "shell:RecycleBinFolder".into(),
        ]);
        let fk = file.display().to_string().replace('\\', "/").trim_end_matches('/').to_lowercase();
        let dk = dir.display().to_string().replace('\\', "/").trim_end_matches('/').to_lowercase();
        assert_eq!(stats.get(&fk).map(|s| (s.size, s.kind.as_str())), Some((7, "file")));
        assert_eq!(stats.get(&dk).map(|s| (s.size, s.kind.as_str())), Some((0, "dir")));
        assert_eq!(stats.len(), 2);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn workspace_file_save_load_and_backup_recovery() {
        let dir = std::env::temp_dir().join(format!("canopy-ws-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("workspace.json");

        assert_eq!(super::load_workspace_file_at(&file).unwrap(), None);
        super::save_workspace_file_at(&file, r#"{"pages":[1]}"#).unwrap();
        assert_eq!(super::load_workspace_file_at(&file).unwrap().as_deref(), Some(r#"{"pages":[1]}"#));

        super::save_workspace_file_at(&file, r#"{"pages":[2]}"#).unwrap();
        assert_eq!(super::load_workspace_file_at(&file).unwrap().as_deref(), Some(r#"{"pages":[2]}"#));

        // Corrupt primary JSON -> should recover cleanly from .json.bak
        std::fs::write(&file, "{corrupt json").unwrap();
        assert_eq!(super::load_workspace_file_at(&file).unwrap().as_deref(), Some(r#"{"pages":[1]}"#));

        // Invalid JSON must be rejected before touching disk
        assert!(super::save_workspace_file_at(&file, "not json").is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn get_windows_folders_returns_existing_dirs() {
        let folders = super::get_windows_folders();
        assert!(!folders.desktop.is_empty());
        assert!(!folders.downloads.is_empty());
        assert!(!folders.documents.is_empty());
        assert!(std::path::Path::new(&folders.desktop).is_dir());
        assert!(std::path::Path::new(&folders.downloads).is_dir());
        assert!(std::path::Path::new(&folders.documents).is_dir());
    }

    #[cfg(windows)]
    #[test]
    fn shutdown_flag_and_wake_message_are_distinct() {
        assert_ne!(super::WM_CANOPY_SHOW_MAIN, super::WM_CANOPY_REANCHOR);
        assert!(!super::SHUTTING_DOWN.load(std::sync::atomic::Ordering::Relaxed));
    }

    #[test]
    fn friendly_monitor_name_cleans_gdi_device_strings() {
        assert_eq!(super::friendly_monitor_name(Some(r"\\.\DISPLAY6"), 0, 1), "Primary Display");
        assert_eq!(super::friendly_monitor_name(Some("DISPLAY1"), 0, 2), "Display 1");
        assert_eq!(super::friendly_monitor_name(Some(r"\\.\display2"), 1, 2), "Display 2");
        assert_eq!(super::friendly_monitor_name(Some(""), 0, 1), "Primary Display");
        assert_eq!(super::friendly_monitor_name(None, 1, 2), "Display 2");
        assert_eq!(super::friendly_monitor_name(Some("Studio Monitor"), 0, 1), "Studio Monitor");
    }
}
