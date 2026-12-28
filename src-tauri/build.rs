fn main() {
    println!("cargo:rerun-if-changed=windows/app.manifest");
    #[cfg(windows)]
    if std::env::var("PROFILE").as_deref() == Ok("release") {
        let windows = tauri_build::WindowsAttributes::new()
            .app_manifest(include_str!("windows/app.manifest"));
        let attrs = tauri_build::Attributes::new().windows_attributes(windows);
        tauri_build::try_build(attrs).expect("failed to run tauri build script");
        return;
    }
    tauri_build::build()
}
