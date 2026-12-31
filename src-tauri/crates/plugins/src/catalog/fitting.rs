//! The version of a catalog plugin this Folio can run: the newest, or,
//! when that needs a newer Folio, the newest earlier one that doesn't.

use super::CatalogEntry;
use semver::Version;
use serde::{Deserialize, Serialize};

/// An earlier version the catalog keeps (folio-plugins scripts/history.mjs).
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct EarlierVersion {
    pub version: String,
    /// Its `engines.folio`.
    pub folio: String,
    #[serde(default)]
    pub permissions: Vec<String>,
    pub url: String,
    pub sha256: String,
    #[serde(default)]
    pub size: u64,
}

/// Whether Folio `version` is in `range`: `^1.3.0`, `>=1.3.0`, `1.3.x`,
/// exact or `*`. A pre-release of Folio counts as its release unless the
/// range names a pre-release. The one reading of a plugin's engine range:
/// the window is told the answer (`needs_folio`), it keeps no copy.
pub fn runs_on(range: &str, version: &str) -> bool {
    let range = range.trim();
    if range == "*" {
        return true;
    }
    let base = range
        .trim_start_matches(">=")
        .trim_start_matches('^')
        .trim();
    let release = if base.contains('-') {
        version
    } else {
        version.split('-').next().unwrap_or(version)
    };
    let (Ok(have), base_version) = (Version::parse(release), Version::parse(base)) else {
        return false;
    };
    if let Some(minor) = range.strip_suffix(".x") {
        return format!("{}.{}", have.major, have.minor) == minor;
    }
    let Ok(base) = base_version else { return false };
    if range.starts_with(">=") {
        have >= base
    } else if range.starts_with('^') {
        have >= base && have.major == base.major
    } else {
        have == base
    }
}

/// The Folio a plugin's `range` (its `engines.folio`) asks for, when
/// Folio `app` isn't in it - the range without its `>=` or `^`, for
/// Settings to say so; None when it runs.
pub fn needs_folio(range: &str, app: &str) -> Option<String> {
    (!runs_on(range, app)).then(|| {
        range
            .trim()
            .trim_start_matches(">=")
            .trim_start_matches('^')
            .trim()
            .to_string()
    })
}

/// A manifest's `engines.folio`; `*` when it names none.
pub fn engine_of(manifest: &serde_json::Value) -> &str {
    manifest["engines"]["folio"].as_str().unwrap_or("*")
}

/// The Folio this build is.
pub const APP: &str = ::files::APP_VERSION;

/// `entry` as the version that runs on Folio `app`: the newest, or the
/// newest earlier one that does. When none does, the newest stays, and
/// Settings says which Folio it needs.
pub fn fitted(mut entry: CatalogEntry, app: &str) -> CatalogEntry {
    entry.needs_folio = needs_folio(engine_of(&entry.manifest), app);
    if entry.needs_folio.is_none() {
        return entry;
    }
    let Some(earlier) = entry
        .versions
        .iter()
        .find(|v| runs_on(&v.folio, app))
        .cloned()
    else {
        return entry;
    };
    entry.needs_folio = None;
    entry.manifest["version"] = earlier.version.clone().into();
    entry.manifest["engines"]["folio"] = earlier.folio.clone().into();
    entry.manifest["permissions"] = earlier.permissions.clone().into();
    entry.version = earlier.version;
    entry.url = earlier.url;
    entry.sha256 = earlier.sha256;
    entry.size = earlier.size;
    entry
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn ranges_read_as_the_window_reads_them() {
        assert!(runs_on(">=1.4.2", "1.4.3-rc.1"));
        assert!(!runs_on(">=1.4.3", "1.4.2"));
        assert!(runs_on("^1.3.0", "1.4.2") && !runs_on("^1.3.0", "2.0.0"));
        assert!(runs_on("1.4.x", "1.4.9") && !runs_on("1.4.x", "1.5.0"));
        assert!(!runs_on(">=1.4.3-rc.2", "1.4.3-rc.1"));
        assert!(runs_on(">=1.3.13-rc.2", "1.3.13-rc.12"));
        assert!(runs_on("^1.3.0", "1.3.0-beta.1"));
        assert!(!runs_on("^1.4.0", "1.3.0"));
        assert!(runs_on("*", "9.0.0"));
        assert!(!runs_on(">=1.3.0-beta.2", "1.3.0-beta.1"));
        assert!(runs_on(">=1.3.0-beta.2", "1.3.0"));
        assert!(runs_on(">=1.3.0-beta.2", "1.3.0-beta.2"));
        assert!(runs_on(">=1.3.0", "2.1.0") && runs_on("1.3.x", "1.3.7"));
        assert!(!runs_on("^1.3.0-beta.2", "1.3.0-beta.1"));
        assert!(runs_on("^1.3.0-beta.2", "1.4.0"));
    }

    #[test]
    fn the_window_is_told_which_folio_a_plugin_needs() {
        assert_eq!(needs_folio(">=1.4.3", "1.4.2").as_deref(), Some("1.4.3"));
        assert_eq!(needs_folio(" ^2.0.0 ", "1.4.2").as_deref(), Some("2.0.0"));
        assert_eq!(needs_folio(">=1.4.2", "1.4.2"), None);
        assert_eq!(engine_of(&json!({})), "*");
    }

    #[test]
    fn an_older_folio_gets_the_newest_version_it_runs() {
        let earlier = |version: &str, folio: &str| EarlierVersion {
            version: version.into(),
            folio: folio.into(),
            permissions: vec!["files.read".into()],
            url: format!("u-{version}"),
            sha256: format!("s-{version}"),
            size: 1,
        };
        let entry = CatalogEntry {
            id: "a.b".into(),
            version: "0.3.0".into(),
            manifest: json!({ "version": "0.3.0", "engines": { "folio": ">=1.4.3" } }),
            url: "u-0.3.0".into(),
            versions: vec![earlier("0.2.0", ">=1.4.2"), earlier("0.1.0", ">=1.3.0")],
            ..CatalogEntry::default()
        };
        let got = fitted(entry.clone(), "1.4.2");
        assert_eq!(
            (got.version.as_str(), got.url.as_str()),
            ("0.2.0", "u-0.2.0")
        );
        assert_eq!(got.manifest["engines"]["folio"], ">=1.4.2");
        assert_eq!(got.needs_folio, None);
        assert_eq!(fitted(entry.clone(), "1.4.3").version, "0.3.0");
        // None runs: the newest stays, to say which Folio it needs.
        let none = fitted(entry, "1.2.0");
        assert_eq!(none.version, "0.3.0");
        assert_eq!(none.needs_folio.as_deref(), Some("1.4.3"));
    }
}
