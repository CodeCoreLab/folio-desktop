// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    folio_lib::prepare_portable();
    // The older WebKitGTK renderer on NVIDIA's driver only; set before any
    // thread exists, which makes set_var sound.
    #[cfg(target_os = "linux")]
    folio_lib::linux_renderer::prepare();
    // `folio help`, `folio search ...`: answered and gone before any window.
    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    if let Some(code) = folio_lib::cli::entry() {
        std::process::exit(code);
    }
    folio_lib::run()
}
