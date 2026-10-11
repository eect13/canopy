#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

#[derive(Serialize)]
struct DiskEntry {
    name: String,
    kind: String,
    size: u64,
    mtime: u64,
}

#[tauri::command]
fn set_auto_start(enable: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu
            .create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run")
            .map_err(|err| err.to_string())?;
        if enable {
            let exe = std::env::current_exe().map_err(|err| err.to_string())?;
            let quoted = format!("\"{}\"", exe.display());
            key.set_value("Canopy", &quoted).map_err(|err| err.to_string())?;
        } else {
            match key.delete_value("Canopy") {
                Ok(()) => {}
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
                Err(err) => return Err(err.to_string()),
            }
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = enable;
        Err("Auto-start registers when Canopy runs on Windows.".into())
    }
}

#[tauri::command]
fn auto_start_enabled() -> bool {
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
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
fn pick_folder() -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        let folder = rfd::FileDialog::new()
            .set_title("Folder for this place")
            .pick_folder();
        Ok(folder.map(|path| path.display().to_string()))
    }
    #[cfg(not(windows))]
    {
        Err("Browse opens when Canopy runs on Windows.".into())
    }
}

#[tauri::command]
fn read_folder(path: String) -> Result<Vec<DiskEntry>, String> {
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

#[tauri::command]
fn scan_folder(path: String, recursive: bool) -> Result<Vec<ScanEntry>, String> {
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

#[derive(Serialize)]
struct HashRow {
    path: String,
    hash: String,
    size: u64,
    error: String,
}

#[tauri::command]
fn hash_files(paths: Vec<String>) -> Vec<HashRow> {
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
    match std::fs::rename(&from, &to) {
        Ok(()) => {
            if to.is_file() {
                ok_row(op)
            } else {
                fail(op, "Move did not land.".into())
            }
        }
        Err(_) => {
            if let Err(err) = std::fs::copy(&from, &to) {
                return fail(op, err.to_string());
            }
            if !same_len(&from, &to) {
                let _ = std::fs::remove_file(&to);
                return fail(op, "Copy did not match the source.".into());
            }
            if let Err(err) = std::fs::remove_file(&from) {
                return fail(op, err.to_string());
            }
            ok_row(op)
        }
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
        return match std::fs::rename(&to, &from) {
            Ok(()) => ok_row(op),
            Err(err) => fail(op, err.to_string()),
        };
    }
    fail(op, "Could not put the file back.".into())
}

#[tauri::command]
fn transfer_files(ops: Vec<TransferOp>) -> Vec<TransferRow> {
    ops.iter().take(500).map(transfer_one).collect()
}

#[tauri::command]
fn undo_transfers(ops: Vec<TransferOp>) -> Vec<TransferRow> {
    ops.iter().take(500).map(undo_one).collect()
}

static DISK_DIRTY: AtomicBool = AtomicBool::new(false);
static WATCH_GEN: AtomicU64 = AtomicU64::new(0);

fn folder_stamp(paths: &[PathBuf]) -> u64 {
    let mut stamp = 0_u64;
    let mut seen = 0_u64;
    let mut visited = HashSet::new();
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
                    return stamp;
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
                stamp = stamp.wrapping_add(meta.len()).wrapping_add(mtime).wrapping_add(seen);
            }
        }
    }
    stamp
}

#[tauri::command]
fn watch_folders(paths: Vec<String>) -> Result<(), String> {
    let generation = WATCH_GEN.fetch_add(1, Ordering::Relaxed) + 1;
    let folders: Vec<PathBuf> = paths
        .into_iter()
        .map(|path| PathBuf::from(path.trim().to_string()))
        .filter(|path| path.is_dir())
        .collect();
    if folders.is_empty() {
        return Ok(());
    }
    std::thread::spawn(move || {
        let mut seen = folder_stamp(&folders);
        while WATCH_GEN.load(Ordering::Relaxed) == generation {
            std::thread::sleep(Duration::from_secs(2));
            if WATCH_GEN.load(Ordering::Relaxed) != generation {
                break;
            }
            let next = folder_stamp(&folders);
            if next != seen {
                seen = next;
                DISK_DIRTY.store(true, Ordering::Relaxed);
            }
        }
    });
    Ok(())
}

#[tauri::command]
fn disk_dirty() -> bool {
    DISK_DIRTY.swap(false, Ordering::Relaxed)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            set_auto_start,
            auto_start_enabled,
            pick_folder,
            read_folder,
            scan_folder,
            hash_files,
            transfer_files,
            undo_transfers,
            watch_folders,
            disk_dirty
        ])
        .run(tauri::generate_context!())
        .expect("error while running Canopy");
}

#[cfg(test)]
mod tests {
    use super::{transfer_one, undo_one, TransferOp};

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
}
