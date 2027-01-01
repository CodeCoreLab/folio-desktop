//! Code block formatting: a block's language and text go to
//! `files::format`, which formats JSON here and runs an installed formatter
//! for the rest.

/// Formats `text` as `language`. Err is the formatter's own message, or why
/// it couldn't run.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn format_code(language: String, text: String) -> Result<String, String> {
    files::format::format_code(language, text).await
}
