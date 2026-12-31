//! `folio://<plugin id>/<path>?<query>` links opened from outside Folio, for
//! the plugin they name. They wait here until a window takes them, so one
//! arriving during startup isn't lost.

use std::sync::Mutex;

/// The scheme Folio answers to.
#[cfg(desktop)]
pub const SCHEME: &str = "folio";

/// Links not yet taken by a window, oldest first.
static PENDING: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Whether a launch argument is one of these links, not a file to open.
#[cfg(desktop)]
pub fn is_folio_uri(arg: &str) -> bool {
    arg.get(..SCHEME.len() + 3)
        .is_some_and(|start| start.eq_ignore_ascii_case(&format!("{SCHEME}://")))
}

/// Queues `url` for the windows and tells them one came.
#[cfg(desktop)]
pub fn deliver(url: &str) {
    if !is_folio_uri(url) {
        return;
    }
    // A notification's click (Windows): no plugin id has no dot.
    #[cfg(desktop)]
    if let Some(id) = notification_id(url) {
        super::host::notification_clicked(id);
        return;
    }
    PENDING.lock().unwrap().push(url.to_string());
    ::files::host::emit("plugin-uri", ());
}

/// `folio://notification/<id>`: a notification's click, not a plugin's link.
#[cfg(desktop)]
pub fn notification_id(url: &str) -> Option<&str> {
    let rest = &url[SCHEME.len() + 3..];
    rest.strip_prefix("notification/")
        .filter(|id| !id.is_empty() && id.chars().all(|c| c.is_ascii_hexdigit()))
}

/// Hands the waiting links to the window that asks, and forgets them.
pub fn plugin_take_uris() -> Vec<String> {
    std::mem::take(&mut *PENDING.lock().unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_links_from_files() {
        assert!(is_folio_uri("folio://codecorelab.zotero/item?key=AB12"));
        assert!(is_folio_uri("FOLIO://x.y/"));
        assert!(!is_folio_uri("folio:/x"));
        assert!(!is_folio_uri("/home/me/folio://x.md"));
        assert!(!is_folio_uri("notes.md"));
        assert!(!is_folio_uri("tex"));
    }

    #[test]
    fn a_notifications_click_is_told_from_a_plugins_link() {
        assert_eq!(notification_id("folio://notification/0af3"), Some("0af3"));
        assert_eq!(notification_id("folio://notification/"), None);
        assert_eq!(notification_id("folio://notification/../x"), None);
        assert_eq!(notification_id("folio://codecorelab.zotero/item"), None);
    }
}
