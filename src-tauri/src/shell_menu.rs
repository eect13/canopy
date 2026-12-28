use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellMenuExtraItem {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub separator_after: bool,
    #[serde(default)]
    pub checked: bool,
    #[serde(default)]
    pub children: Vec<ShellMenuExtraItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellMenuRequest {
    /// "item" | "folderBg" | "desktopBg"
    pub kind: String,
    pub path: Option<String>,
    #[serde(default)]
    pub canopy_items: Vec<ShellMenuExtraItem>,
    /// "top" | "bottom" | "submenu"
    pub placement: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellMenuResult {
    /// "dismissed" | "shell" | "rename" | "canopy"
    pub outcome: String,
    pub canopy_id: Option<String>,
    pub verb: Option<String>,
}

#[cfg(windows)]
pub fn enable_dark_context_menus() {
    use windows::core::{w, PCSTR};
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};

    unsafe {
        if let Ok(uxtheme) = LoadLibraryW(w!("uxtheme.dll")) {
            if let Some(set_mode) = GetProcAddress(uxtheme, PCSTR(135usize as *const u8)) {
                let func: extern "system" fn(i32) -> i32 = std::mem::transmute(set_mode);
                let _ = func(1); // AllowDark
            }
            if let Some(flush) = GetProcAddress(uxtheme, PCSTR(136usize as *const u8)) {
                let func: extern "system" fn() = std::mem::transmute(flush);
                func();
            }
        }
    }
}

#[tauri::command]
pub async fn show_shell_context_menu(req: ShellMenuRequest) -> Result<ShellMenuResult, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || win_impl::dispatch(req))
            .await
            .map_err(|err| format!("Shell menu task failed: {err}"))?
    }
    #[cfg(not(windows))]
    {
        let _ = req;
        Err("Native shell context menu is only available on Windows.".into())
    }
}

#[cfg(windows)]
mod win_impl {
    use super::{ShellMenuExtraItem, ShellMenuRequest, ShellMenuResult};
    use std::cell::RefCell;
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::mpsc::{self, Sender, SyncSender};
    use std::sync::{Mutex, OnceLock};
    use windows::core::{w, Interface, PCSTR, PCWSTR, PSTR};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
    use windows::Win32::System::Com::{CoTaskMemFree, IBindCtx};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::Ole::OleInitialize;
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_SHIFT};
    use windows::Win32::UI::Shell::Common::ITEMIDLIST;
    use windows::Win32::UI::Shell::{
        IContextMenu, IContextMenu2, IContextMenu3, IShellFolder, SHBindToParent,
        SHGetDesktopFolder, SHParseDisplayName, CMF_CANRENAME, CMF_EXPLORE, CMF_EXTENDEDVERBS,
        CMF_NORMAL, CMIC_MASK_PTINVOKE, CMINVOKECOMMANDINFO, CMINVOKECOMMANDINFOEX,
        GCS_VERBA, GCS_VERBW, SEE_MASK_UNICODE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu, DestroyWindow,
        DispatchMessageW, GetCursorPos, GetMessageW, InsertMenuW, PostMessageW, PostThreadMessageW,
        RegisterClassW, SetForegroundWindow, TrackPopupMenuEx, TranslateMessage, HMENU,
        MF_BYPOSITION, MF_CHECKED, MF_POPUP, MF_SEPARATOR, MF_STRING, MSG, SW_SHOWNORMAL,
        TPM_LEFTALIGN, TPM_RETURNCMD, TPM_RIGHTBUTTON, WM_APP, WM_DRAWITEM, WM_INITMENUPOPUP,
        WM_MEASUREITEM, WM_MENUCHAR, WM_NULL, WNDCLASSW, WS_EX_TOOLWINDOW, WS_POPUP,
    };

    const ID_CANOPY_FIRST: u32 = 1;
    const ID_CANOPY_LAST: u32 = 99;
    const ID_SHELL_FIRST: u32 = 100;
    const ID_SHELL_LAST: u32 = 0x7FFF;
    const WM_CANOPY_SHELL_JOB: u32 = WM_APP + 10;

    struct Job {
        req: ShellMenuRequest,
        reply: SyncSender<Result<ShellMenuResult, String>>,
    }

    static JOB_SENDER: OnceLock<Mutex<Option<Sender<Job>>>> = OnceLock::new();
    static WORKER_TID: AtomicU32 = AtomicU32::new(0);
    static CLASS_READY: OnceLock<Result<(), String>> = OnceLock::new();

    thread_local! {
        static ACTIVE_CM3: RefCell<Option<IContextMenu3>> = const { RefCell::new(None) };
        static ACTIVE_CM2: RefCell<Option<IContextMenu2>> = const { RefCell::new(None) };
    }

    struct BuiltMenu {
        hmenu: HMENU,
        cm: IContextMenu,
        canopy_map: Vec<(u32, String)>,
    }

    impl Drop for BuiltMenu {
        fn drop(&mut self) {
            unsafe {
                let _ = DestroyMenu(self.hmenu);
            }
        }
    }

    struct HostWindow(HWND);

    impl Drop for HostWindow {
        fn drop(&mut self) {
            unsafe {
                let _ = DestroyWindow(self.0);
            }
        }
    }

    fn wide_z(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    fn ensure_worker() -> Result<Sender<Job>, String> {
        let cell = JOB_SENDER.get_or_init(|| Mutex::new(None));
        let mut guard = cell.lock().map_err(|_| "Shell menu worker lock poisoned.".to_string())?;
        if let Some(ref tx) = *guard {
            return Ok(tx.clone());
        }

        let (tx, rx) = mpsc::channel::<Job>();
        let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<u32, String>>(1);

        std::thread::Builder::new()
            .name("canopy-shell-menu-sta".into())
            .spawn(move || unsafe {
                if let Err(err) = OleInitialize(None) {
                    let _ = ready_tx.send(Err(format!("OleInitialize failed: {err}")));
                    return;
                }
                let tid = GetCurrentThreadId();
                WORKER_TID.store(tid, Ordering::Release);
                // Force creation of the thread message queue before signaling ready.
                let mut msg = MSG::default();
                let _ = windows::Win32::UI::WindowsAndMessaging::PeekMessageW(
                    &mut msg,
                    None,
                    0,
                    0,
                    windows::Win32::UI::WindowsAndMessaging::PM_NOREMOVE,
                );
                let _ = ready_tx.send(Ok(tid));

                loop {
                    let ret = GetMessageW(&mut msg, None, 0, 0);
                    if ret.0 <= 0 {
                        break;
                    }
                    if msg.message == WM_CANOPY_SHELL_JOB {
                        while let Ok(job) = rx.try_recv() {
                            let res = show_menu_on_sta_thread(job.req);
                            let _ = job.reply.send(res);
                        }
                        continue;
                    }
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            })
            .map_err(|err| format!("Failed to spawn shell menu thread: {err}"))?;

        let tid_res = ready_rx
            .recv()
            .map_err(|_| "Shell menu thread exited before initializing.".to_string())?;
        tid_res?;
        *guard = Some(tx.clone());
        Ok(tx)
    }

    pub fn dispatch(req: ShellMenuRequest) -> Result<ShellMenuResult, String> {
        let tx = ensure_worker()?;
        let (reply_tx, reply_rx) = mpsc::sync_channel(1);
        tx.send(Job { req, reply: reply_tx })
            .map_err(|_| "Shell menu worker stopped.".to_string())?;
        let tid = WORKER_TID.load(Ordering::Acquire);
        if tid != 0 {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_CANOPY_SHELL_JOB, WPARAM(0), LPARAM(0));
            }
        }
        reply_rx
            .recv()
            .map_err(|_| "Shell menu did not return a response.".to_string())?
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        match msg {
            WM_MENUCHAR => {
                let handled = ACTIVE_CM3.with(|cell| {
                    if let Some(ref cm3) = *cell.borrow() {
                        let mut result = LRESULT(0);
                        if cm3.HandleMenuMsg2(msg, wparam, lparam, Some(&mut result)).is_ok() {
                            return Some(result);
                        }
                    }
                    None
                });
                if let Some(res) = handled {
                    return res;
                }
            }
            WM_INITMENUPOPUP | WM_DRAWITEM | WM_MEASUREITEM => {
                let handled3 = ACTIVE_CM3.with(|cell| {
                    if let Some(ref cm3) = *cell.borrow() {
                        return cm3.HandleMenuMsg2(msg, wparam, lparam, None).is_ok();
                    }
                    false
                });
                if handled3 {
                    return LRESULT(0);
                }
                let handled2 = ACTIVE_CM2.with(|cell| {
                    if let Some(ref cm2) = *cell.borrow() {
                        return cm2.HandleMenuMsg(msg, wparam, lparam).is_ok();
                    }
                    false
                });
                if handled2 {
                    return LRESULT(0);
                }
            }
            _ => {}
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    fn ensure_host_class() -> Result<(), String> {
        CLASS_READY
            .get_or_init(|| unsafe {
                let hmod = GetModuleHandleW(None)
                    .map_err(|err| format!("GetModuleHandleW failed: {err}"))?;
                let wc = WNDCLASSW {
                    lpfnWndProc: Some(wnd_proc),
                    hInstance: hmod.into(),
                    lpszClassName: w!("CanopyShellMenuHost"),
                    ..Default::default()
                };
                let atom = RegisterClassW(&wc);
                if atom == 0 {
                    // ERROR_CLASS_ALREADY_EXISTS (1410) is safe.
                    let err = windows::Win32::Foundation::GetLastError();
                    if err.0 != 1410 {
                        return Err(format!("RegisterClassW failed: {:?}", err));
                    }
                }
                Ok(())
            })
            .clone()
    }

    fn create_host_window(x: i32, y: i32) -> Result<HostWindow, String> {
        ensure_host_class()?;
        unsafe {
            let hmod = GetModuleHandleW(None)
                .map_err(|err| format!("GetModuleHandleW failed: {err}"))?;
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW,
                w!("CanopyShellMenuHost"),
                w!(""),
                WS_POPUP,
                x,
                y,
                0,
                0,
                None,
                None,
                Some(hmod.into()),
                None,
            )
            .map_err(|err| format!("CreateWindowExW failed: {err}"))?;
            Ok(HostWindow(hwnd))
        }
    }

    fn parse_pidl(path: &str) -> Result<*mut ITEMIDLIST, String> {
        let wide = wide_z(path);
        let mut pidl: *mut ITEMIDLIST = std::ptr::null_mut();
        unsafe {
            SHParseDisplayName(PCWSTR(wide.as_ptr()), None::<&IBindCtx>, &mut pidl, 0, None)
                .map_err(|err| format!("SHParseDisplayName failed for {path}: {err}"))?;
        }
        if pidl.is_null() {
            return Err(format!("SHParseDisplayName returned null for {path}."));
        }
        Ok(pidl)
    }

    fn get_desktop_bg_cm(hwnd: HWND) -> Result<IContextMenu, String> {
        unsafe {
            let desktop = SHGetDesktopFolder()
                .map_err(|err| format!("SHGetDesktopFolder failed: {err}"))?;
            if let Ok(cm) = desktop.CreateViewObject::<IContextMenu>(hwnd) {
                return Ok(cm);
            }
            if let Some(desk_dir) = dirs::desktop_dir() {
                if let Ok(pidl) = parse_pidl(&desk_dir.to_string_lossy()) {
                    let res = desktop
                        .BindToObject::<Option<&IBindCtx>, IShellFolder>(pidl, None)
                        .and_then(|folder| folder.CreateViewObject::<IContextMenu>(hwnd));
                    CoTaskMemFree(Some(pidl as *const _));
                    if let Ok(cm) = res {
                        return Ok(cm);
                    }
                }
            }
            Err("Could not obtain Windows Desktop background menu.".into())
        }
    }

    fn acquire_context_menu(hwnd: HWND, req: &ShellMenuRequest) -> Result<IContextMenu, String> {
        unsafe {
            match req.kind.as_str() {
                "item" => {
                    let path_str = req
                        .path
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .ok_or_else(|| "Missing path for item context menu.".to_string())?;
                    if !Path::new(path_str).exists() {
                        return Err("That file or folder no longer exists.".into());
                    }
                    let pidl = parse_pidl(path_str)?;
                    let mut child_pidl: *mut ITEMIDLIST = std::ptr::null_mut();
                    let parent_res: Result<IShellFolder, _> = SHBindToParent(pidl, Some(&mut child_pidl));
                    let cm_res = parent_res.and_then(|parent| {
                        let items = [child_pidl as *const ITEMIDLIST];
                        parent.GetUIObjectOf::<IContextMenu>(hwnd, &items, None)
                    });
                    CoTaskMemFree(Some(pidl as *const _));
                    cm_res.map_err(|err| format!("Could not get shell context menu: {err}"))
                }
                "folderBg" => {
                    let path_str = req
                        .path
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .ok_or_else(|| "Missing path for folder context menu.".to_string())?;
                    if !Path::new(path_str).is_dir() {
                        return Err("That folder no longer exists.".into());
                    }
                    let pidl = parse_pidl(path_str)?;
                    let desktop = SHGetDesktopFolder();
                    let cm_res = desktop.and_then(|d| {
                        let folder: IShellFolder = d.BindToObject(pidl, None::<&IBindCtx>)?;
                        folder.CreateViewObject::<IContextMenu>(hwnd)
                    });
                    CoTaskMemFree(Some(pidl as *const _));
                    cm_res.map_err(|err| format!("Could not get folder background menu: {err}"))
                }
                "desktopBg" => get_desktop_bg_cm(hwnd),
                other => Err(format!("Unsupported shell menu kind: {other}")),
            }
        }
    }

    fn append_items_recursive(
        target: HMENU,
        items: &[ShellMenuExtraItem],
        next_id: &mut u32,
        map: &mut Vec<(u32, String)>,
        insert_pos: Option<&mut u32>,
    ) -> Result<(), String> {
        let mut pos_opt = insert_pos;
        unsafe {
            for (idx, item) in items.iter().enumerate() {
                if *next_id > ID_CANOPY_LAST {
                    break;
                }
                let label_w = wide_z(&item.label);
                if !item.children.is_empty() {
                    let sub = CreatePopupMenu()
                        .map_err(|err| format!("CreatePopupMenu failed for submenu '{}': {err}", item.label))?;
                    append_items_recursive(sub, &item.children, next_id, map, None)?;
                    if let Some(pos) = pos_opt.as_deref_mut() {
                        let _ = InsertMenuW(target, *pos, MF_BYPOSITION | MF_POPUP, sub.0 as usize, PCWSTR(label_w.as_ptr()));
                        *pos += 1;
                    } else {
                        let _ = AppendMenuW(target, MF_POPUP, sub.0 as usize, PCWSTR(label_w.as_ptr()));
                    }
                } else {
                    let id = *next_id;
                    *next_id += 1;
                    let mut flags = MF_STRING;
                    if item.checked {
                        flags |= MF_CHECKED;
                    }
                    if let Some(pos) = pos_opt.as_deref_mut() {
                        let _ = InsertMenuW(target, *pos, MF_BYPOSITION | flags, id as usize, PCWSTR(label_w.as_ptr()));
                        *pos += 1;
                    } else {
                        let _ = AppendMenuW(target, flags, id as usize, PCWSTR(label_w.as_ptr()));
                    }
                    map.push((id, item.id.clone()));
                }
                if item.separator_after && idx + 1 < items.len() {
                    if let Some(pos) = pos_opt.as_deref_mut() {
                        let _ = InsertMenuW(target, *pos, MF_BYPOSITION | MF_SEPARATOR, 0, None);
                        *pos += 1;
                    } else {
                        let _ = AppendMenuW(target, MF_SEPARATOR, 0, None);
                    }
                }
            }
        }
        Ok(())
    }

    fn inject_canopy_items(
        hmenu: HMENU,
        items: &[ShellMenuExtraItem],
        placement: &str,
    ) -> Result<Vec<(u32, String)>, String> {
        let mut map = Vec::new();
        if items.is_empty() {
            return Ok(map);
        }
        let mut next_id = ID_CANOPY_FIRST;

        unsafe {
            match placement {
                "top" => {
                    let mut pos = 0u32;
                    append_items_recursive(hmenu, items, &mut next_id, &mut map, Some(&mut pos))?;
                    let _ = InsertMenuW(hmenu, pos, MF_BYPOSITION | MF_SEPARATOR, 0, None);
                }
                "submenu" => {
                    let sub = CreatePopupMenu()
                        .map_err(|err| format!("CreatePopupMenu failed for Canopy submenu: {err}"))?;
                    append_items_recursive(sub, items, &mut next_id, &mut map, None)?;
                    let _ = AppendMenuW(hmenu, MF_SEPARATOR, 0, None);
                    let title_w = wide_z("Canopy");
                    let _ = AppendMenuW(
                        hmenu,
                        MF_POPUP,
                        sub.0 as usize,
                        PCWSTR(title_w.as_ptr()),
                    );
                }
                _ => {
                    // "bottom"
                    let _ = AppendMenuW(hmenu, MF_SEPARATOR, 0, None);
                    append_items_recursive(hmenu, items, &mut next_id, &mut map, None)?;
                }
            }
        }
        Ok(map)
    }

    fn build_shell_menu(hwnd: HWND, req: &ShellMenuRequest) -> Result<BuiltMenu, String> {
        let cm = acquire_context_menu(hwnd, req)?;
        let hmenu = unsafe {
            CreatePopupMenu().map_err(|err| format!("CreatePopupMenu failed: {err}"))?
        };
        let shift_down = unsafe { GetKeyState(VK_SHIFT.0 as i32) < 0 };
        let ext_flags = if shift_down { CMF_EXTENDEDVERBS } else { 0 };
        let qflags = match req.kind.as_str() {
            "item" => CMF_NORMAL | CMF_EXPLORE | CMF_CANRENAME | ext_flags,
            _ => CMF_NORMAL | CMF_EXPLORE | ext_flags,
        };

        let hr = unsafe { cm.QueryContextMenu(hmenu, 0, ID_SHELL_FIRST, ID_SHELL_LAST, qflags) };
        if hr.is_err() {
            unsafe {
                let _ = DestroyMenu(hmenu);
            }
            return Err(format!("QueryContextMenu failed: {hr:?}"));
        }

        let default_placement = if req.kind == "desktopBg" { "top" } else { "bottom" };
        let placement = req.placement.as_deref().unwrap_or(default_placement);
        let canopy_map = match inject_canopy_items(hmenu, &req.canopy_items, placement) {
            Ok(map) => map,
            Err(err) => {
                unsafe {
                    let _ = DestroyMenu(hmenu);
                }
                return Err(err);
            }
        };

        Ok(BuiltMenu { hmenu, cm, canopy_map })
    }

    fn read_verb(cm: &IContextMenu, offset: u32) -> Option<String> {
        unsafe {
            let mut wbuf = [0u16; 128];
            let hr_w = cm.GetCommandString(
                offset as usize,
                GCS_VERBW,
                None,
                PSTR(wbuf.as_mut_ptr() as *mut u8),
                wbuf.len() as u32,
            );
            if hr_w.is_ok() {
                let len = wbuf.iter().position(|&c| c == 0).unwrap_or(wbuf.len());
                let s = String::from_utf16_lossy(&wbuf[..len]).trim().to_lowercase();
                if !s.is_empty() {
                    return Some(s);
                }
            }
            let mut abuf = [0u8; 128];
            let hr_a = cm.GetCommandString(
                offset as usize,
                GCS_VERBA,
                None,
                PSTR(abuf.as_mut_ptr()),
                abuf.len() as u32,
            );
            if hr_a.is_ok() {
                let len = abuf.iter().position(|&c| c == 0).unwrap_or(abuf.len());
                let s = String::from_utf8_lossy(&abuf[..len]).trim().to_lowercase();
                if !s.is_empty() {
                    return Some(s);
                }
            }
            None
        }
    }

    fn show_menu_on_sta_thread(req: ShellMenuRequest) -> Result<ShellMenuResult, String> {
        let mut pt = POINT::default();
        unsafe {
            let _ = GetCursorPos(&mut pt);
        }
        let host = create_host_window(pt.x, pt.y)?;
        let built = build_shell_menu(host.0, &req)?;

        let cm3 = built.cm.cast::<IContextMenu3>().ok();
        let cm2 = if cm3.is_none() {
            built.cm.cast::<IContextMenu2>().ok()
        } else {
            None
        };
        ACTIVE_CM3.with(|cell| *cell.borrow_mut() = cm3);
        ACTIVE_CM2.with(|cell| *cell.borrow_mut() = cm2);

        let cmd = unsafe {
            let _ = SetForegroundWindow(host.0);
            let ret = TrackPopupMenuEx(
                built.hmenu,
                (TPM_RETURNCMD | TPM_RIGHTBUTTON | TPM_LEFTALIGN).0,
                pt.x,
                pt.y,
                host.0,
                None,
            );
            let _ = PostMessageW(Some(host.0), WM_NULL, WPARAM(0), LPARAM(0));
            ret.0 as u32
        };

        ACTIVE_CM3.with(|cell| *cell.borrow_mut() = None);
        ACTIVE_CM2.with(|cell| *cell.borrow_mut() = None);

        if cmd == 0 {
            return Ok(ShellMenuResult {
                outcome: "dismissed".into(),
                canopy_id: None,
                verb: None,
            });
        }

        if (ID_CANOPY_FIRST..=ID_CANOPY_LAST).contains(&cmd) {
            let canopy_id = built
                .canopy_map
                .iter()
                .find(|(id, _)| *id == cmd)
                .map(|(_, cid)| cid.clone());
            return Ok(ShellMenuResult {
                outcome: "canopy".into(),
                canopy_id,
                verb: None,
            });
        }

        if cmd >= ID_SHELL_FIRST {
            let offset = cmd - ID_SHELL_FIRST;
            let verb = read_verb(&built.cm, offset);

            if verb.as_deref() == Some("rename") {
                return Ok(ShellMenuResult {
                    outcome: "rename".into(),
                    canopy_id: None,
                    verb,
                });
            }

            if verb.as_deref() == Some("properties") {
                if let Some(ref p) = req.path {
                    crate::open_file_properties_dialog(p.clone())?;
                    return Ok(ShellMenuResult {
                        outcome: "shell".into(),
                        canopy_id: None,
                        verb,
                    });
                }
            }

            let info = CMINVOKECOMMANDINFOEX {
                cbSize: std::mem::size_of::<CMINVOKECOMMANDINFOEX>() as u32,
                fMask: SEE_MASK_UNICODE | CMIC_MASK_PTINVOKE,
                hwnd: HWND::default(),
                lpVerb: PCSTR(offset as usize as *const u8),
                lpVerbW: PCWSTR(offset as usize as *const u16),
                nShow: SW_SHOWNORMAL.0,
                ptInvoke: pt,
                ..Default::default()
            };
            let hr = unsafe {
                built.cm.InvokeCommand(&info as *const _ as *const CMINVOKECOMMANDINFO)
            };
            if hr.is_err() {
                return Err(format!("Shell command failed: {hr:?}"));
            }
            return Ok(ShellMenuResult {
                outcome: "shell".into(),
                canopy_id: None,
                verb,
            });
        }

        Ok(ShellMenuResult {
            outcome: "dismissed".into(),
            canopy_id: None,
            verb: None,
        })
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use windows::Win32::UI::WindowsAndMessaging::GetMenuItemCount;

        fn with_sta_test<F: FnOnce() + Send + 'static>(f: F) {
            let (tx, rx) = mpsc::sync_channel(1);
            std::thread::spawn(move || unsafe {
                let _ = OleInitialize(None);
                let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(f));
                let _ = tx.send(res);
            });
            match rx.recv().expect("test thread died") {
                Ok(()) => {}
                Err(payload) => std::panic::resume_unwind(payload),
            }
        }

        #[test]
        fn shell_menu_populates_real_windows_file_menu_and_injects_canopy_items() {
            with_sta_test(|| {
                let host = create_host_window(0, 0).expect("host window");
                let req = ShellMenuRequest {
                    kind: "item".into(),
                    path: Some(r"C:\Windows\notepad.exe".into()),
                    canopy_items: vec![
                        ShellMenuExtraItem {
                            id: "pin".into(),
                            label: "Pin to Pinboard".into(),
                            separator_after: false,
                            checked: false,
                            children: vec![],
                        },
                        ShellMenuExtraItem {
                            id: "remove".into(),
                            label: "Remove from fence".into(),
                            separator_after: false,
                            checked: false,
                            children: vec![],
                        },
                    ],
                    placement: Some("bottom".into()),
                };
                let built = build_shell_menu(host.0, &req).expect("build file menu");
                let count = unsafe { GetMenuItemCount(Some(built.hmenu)) };
                assert!(count > 4, "expected >4 menu items for notepad.exe, got {count}");
                assert_eq!(built.canopy_map.len(), 2);
            });
        }

        #[test]
        fn shell_menu_populates_folder_bg_and_desktop_bg() {
            with_sta_test(|| {
                let host = create_host_window(0, 0).expect("host window");
                let folder_req = ShellMenuRequest {
                    kind: "folderBg".into(),
                    path: Some(r"C:\Windows".into()),
                    canopy_items: vec![ShellMenuExtraItem {
                        id: "refresh".into(),
                        label: "Refresh fence".into(),
                        separator_after: false,
                        checked: false,
                        children: vec![],
                    }],
                    placement: Some("bottom".into()),
                };
                let folder_menu = build_shell_menu(host.0, &folder_req).expect("build folderBg");
                let folder_count = unsafe { GetMenuItemCount(Some(folder_menu.hmenu)) };
                assert!(folder_count > 2, "expected >2 folderBg items, got {folder_count}");

                let desk_req = ShellMenuRequest {
                    kind: "desktopBg".into(),
                    path: None,
                    canopy_items: vec![
                        ShellMenuExtraItem {
                            id: "new-apps".into(),
                            label: "New App Fence here".into(),
                            separator_after: false,
                            checked: false,
                            children: vec![],
                        },
                        ShellMenuExtraItem {
                            id: "open-manager".into(),
                            label: "Open Canopy Manager".into(),
                            separator_after: true,
                            checked: false,
                            children: vec![],
                        },
                    ],
                    placement: Some("top".into()),
                };
                let desk_menu = build_shell_menu(host.0, &desk_req).expect("build desktopBg");
                let desk_count = unsafe { GetMenuItemCount(Some(desk_menu.hmenu)) };
                assert!(desk_count > 2, "expected >2 desktopBg items, got {desk_count}");
            });
        }

        #[test]
        fn shell_menu_injects_nested_view_and_sort_submenus() {
            with_sta_test(|| {
                let host = create_host_window(0, 0).expect("host window");
                let leaf = |id: &str, label: &str, checked: bool| ShellMenuExtraItem {
                    id: id.into(),
                    label: label.into(),
                    separator_after: false,
                    checked,
                    children: vec![],
                };
                let items = vec![
                    ShellMenuExtraItem {
                        id: "view".into(),
                        label: "View".into(),
                        separator_after: false,
                        checked: false,
                        children: vec![
                            leaf("view:large", "Large icons", false),
                            leaf("view:medium", "Medium icons", true),
                            leaf("view:small", "Small icons", false),
                        ],
                    },
                    ShellMenuExtraItem {
                        id: "sort".into(),
                        label: "Sort by".into(),
                        separator_after: false,
                        checked: false,
                        children: vec![
                            leaf("sort:name", "Name", true),
                            leaf("sort:modified", "Date modified", false),
                            leaf("sort:type", "Type", false),
                            leaf("sort:size", "Size", false),
                        ],
                    },
                    leaf("refresh", "Refresh", false),
                ];

                let desk_req = ShellMenuRequest {
                    kind: "desktopBg".into(),
                    path: None,
                    canopy_items: items.clone(),
                    placement: Some("top".into()),
                };
                let desk_menu = build_shell_menu(host.0, &desk_req).expect("build desktopBg with submenus");
                assert_eq!(desk_menu.canopy_map.len(), 8);
                assert!(unsafe { GetMenuItemCount(Some(desk_menu.hmenu)) } >= 4);

                let folder_req = ShellMenuRequest {
                    kind: "folderBg".into(),
                    path: Some(r"C:\Windows".into()),
                    canopy_items: items,
                    placement: Some("top".into()),
                };
                let folder_menu = build_shell_menu(host.0, &folder_req).expect("build folderBg with submenus");
                assert_eq!(folder_menu.canopy_map.len(), 8);
                assert!(unsafe { GetMenuItemCount(Some(folder_menu.hmenu)) } >= 4);
            });
        }
    }
}
