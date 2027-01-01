//! Code block formatting: JSON formatted here, other languages through a
//! formatter the user installed (prettier, ruff, black, rustfmt, gofmt,
//! clang-format), run once over the block's text through stdin, never a
//! shell. A formatter that refuses says why in its own words.

use std::io::{Read, Write};
use std::path::Path;
use std::process::Stdio;
use std::time::{Duration, Instant};

use crate::programs;
use crate::spawn;

/// How long a formatter may run: a code block is a moment's work, not a
/// build.
const TIMEOUT: Duration = Duration::from_secs(20);

/// A formatter that knows a language: the program, and the words that tell
/// it which language the text is.
struct Formatter {
    /// The program's name, as it is installed.
    id: &'static str,
    args: &'static [&'static str],
}

/// One formatter entry of the table.
fn formatter(id: &'static str, args: &'static [&'static str]) -> Formatter {
    Formatter { id, args }
}

/// The formatters that could format `language`, in the order they are
/// tried: a formatter that isn't installed leaves the next a chance.
fn formatters_for(language: &str) -> Vec<Formatter> {
    match language {
        // JSON is formatted here: no program to find, and a block is small.
        "json" | "jsonc" | "json5" => Vec::new(),
        "javascript" | "js" | "jsx" | "mjs" | "cjs" => {
            vec![formatter("prettier", &["--parser", "babel"])]
        }
        "typescript" | "ts" | "tsx" => {
            vec![formatter("prettier", &["--parser", "typescript"])]
        }
        "css" | "scss" | "less" => vec![formatter("prettier", &["--parser", "css"])],
        "html" | "vue" => vec![formatter("prettier", &["--parser", "html"])],
        "markdown" | "md" => vec![formatter("prettier", &["--parser", "markdown"])],
        "yaml" | "yml" => vec![formatter("prettier", &["--parser", "yaml"])],
        "python" | "py" => vec![
            formatter("ruff", &["format", "-"]),
            formatter("black", &["-"]),
        ],
        "rust" | "rs" => vec![formatter("rustfmt", &["--edition", "2021"])],
        "go" | "golang" => vec![formatter("gofmt", &[])],
        "c" => vec![formatter("clang-format", &["--assume-filename=block.c"])],
        "cpp" | "c++" => vec![formatter("clang-format", &["--assume-filename=block.cpp"])],
        _ => Vec::new(),
    }
}

/// Formats `text` as `language`. Blocking: the login shell may be asked
/// for the PATH the first time; callers on a runtime go through
/// [`format_code`].
pub fn format_blocking(language: &str, text: &str) -> Result<String, String> {
    let language = language.trim().to_ascii_lowercase();
    if matches!(language.as_str(), "json" | "jsonc" | "json5") {
        return format_json(text);
    }
    let formatters = formatters_for(&language);
    if formatters.is_empty() {
        return Err(format!("No formatter is set up for \"{language}\"."));
    }
    let path = programs::login_path();
    let found = formatters
        .iter()
        .find_map(|f| programs::find_program(f.id, &path).map(|program| (f, program)));
    let Some((formatter, program)) = found else {
        let names: Vec<&str> = formatters.iter().map(|f| f.id).collect();
        return Err(format!(
            "Install {} to format {language} code.",
            names.join(" or ")
        ));
    };
    run_formatter(&program, formatter, text)
}

/// [`format_blocking`] off the async runtime.
pub async fn format_code(language: String, text: String) -> Result<String, String> {
    crate::runtime::spawn_blocking(move || format_blocking(&language, &text))
        .await
        .map_err(|e| e.to_string())?
}

/// Runs one formatter over `text` through stdin and gives back what it
/// printed, without the newline it ends its output with.
fn run_formatter(program: &Path, formatter: &Formatter, text: &str) -> Result<String, String> {
    let mut child = spawn::quiet_command(program)
        .args(formatter.args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("{} couldn't start: {e}", formatter.id))?;
    // Both pipes are read as it runs: a formatter saying a lot on either
    // would otherwise block on a full pipe and never be waited for.
    let (Some(mut out), Some(mut err)) = (child.stdout.take(), child.stderr.take()) else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(format!("{}: its output couldn't be read.", formatter.id));
    };
    let out_reader = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = out.read_to_string(&mut s);
        s
    });
    let err_reader = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = err.read_to_string(&mut s);
        s
    });
    // The whole text, then the pipe closed: the formatter reads to its end.
    let written = child
        .stdin
        .take()
        .map(|mut stdin| stdin.write_all(text.as_bytes()));
    // Waited for, but not forever.
    let deadline = Instant::now() + TIMEOUT;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(10)),
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{}: {e}", formatter.id));
            }
        }
    };
    let stdout = out_reader.join().unwrap_or_default();
    let stderr = err_reader.join().unwrap_or_default();
    let Some(status) = status else {
        return Err(format!("{} took too long and was stopped.", formatter.id));
    };
    if !status.success() {
        let said = stderr.trim();
        let said = if said.is_empty() { stdout.trim() } else { said };
        return Err(if said.is_empty() {
            format!("{} failed.", formatter.id)
        } else {
            said.to_string()
        });
    }
    // It may have stopped reading early; its own message still says why.
    match written {
        Some(Err(e)) if e.kind() != std::io::ErrorKind::BrokenPipe => {
            return Err(format!("{}: {e}", formatter.id));
        }
        _ => {}
    }
    let formatted = stdout.trim_end_matches(['\r', '\n']).to_string();
    // A formatter that printed nothing would wipe the block: refused.
    if formatted.trim().is_empty() && !text.trim().is_empty() {
        return Err(format!("{} printed nothing.", formatter.id));
    }
    Ok(formatted)
}

/// JSON, formatted here: parsed first, so a mistake says where it is, then
/// indented two spaces a level with the keys in the order they were written.
fn format_json(text: &str) -> Result<String, String> {
    if let Err(e) = serde_json::from_str::<serde_json::Value>(text) {
        return Err(e.to_string());
    }
    Ok(pretty_json(text))
}

/// `text`, known to be JSON: whitespace outside strings becomes the one
/// indentation, everything inside a string is left as written.
fn pretty_json(text: &str) -> String {
    let mut out = String::with_capacity(text.len() * 2);
    let mut depth = 0usize;
    let mut in_string = false;
    let mut escaped = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if in_string {
            out.push(c);
            if escaped {
                escaped = false;
            } else if c == '\\' {
                escaped = true;
            } else if c == '"' {
                in_string = false;
            }
            continue;
        }
        match c {
            '"' => {
                in_string = true;
                out.push(c);
            }
            '{' | '[' => {
                // An empty pair stays on its line: {} and [].
                let close = if c == '{' { '}' } else { ']' };
                let mut look = chars.clone();
                while let Some(&next) = look.peek() {
                    if next.is_whitespace() {
                        look.next();
                    } else {
                        break;
                    }
                }
                if look.peek() == Some(&close) {
                    out.push(c);
                    out.push(close);
                    for ch in chars.by_ref() {
                        if ch == close {
                            break;
                        }
                    }
                } else {
                    depth += 1;
                    out.push(c);
                    out.push('\n');
                    push_indent(&mut out, depth);
                }
            }
            '}' | ']' => {
                depth = depth.saturating_sub(1);
                out.push('\n');
                push_indent(&mut out, depth);
                out.push(c);
            }
            ',' => {
                out.push(',');
                out.push('\n');
                push_indent(&mut out, depth);
            }
            ':' => out.push_str(": "),
            c if c.is_whitespace() => {}
            c => out.push(c),
        }
    }
    out
}

fn push_indent(out: &mut String, depth: usize) {
    for _ in 0..depth {
        out.push_str("  ");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_is_indented_with_its_keys_in_order() {
        let out = format_json("{\"b\":1,\"a\":[1,2],\"c\":{}}").unwrap();
        assert_eq!(
            out,
            "{\n  \"b\": 1,\n  \"a\": [\n    1,\n    2\n  ],\n  \"c\": {}\n}"
        );
    }

    #[test]
    fn strings_keep_their_colons_commas_and_braces() {
        let out = format_json("{\"a\":\"x: y, {z}\"}").unwrap();
        assert_eq!(out, "{\n  \"a\": \"x: y, {z}\"\n}");
    }

    #[test]
    fn broken_json_says_where() {
        let err = format_json("{\n  \"a\": ,\n}").unwrap_err();
        assert!(err.contains("line 2"), "{err}");
    }

    #[test]
    fn a_language_with_no_formatter_is_refused() {
        let err = format_blocking("cobol", "x").unwrap_err();
        assert!(err.contains("cobol"), "{err}");
    }
}
