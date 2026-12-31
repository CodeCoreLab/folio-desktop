//! A text file's bytes as text, and back in the same encoding: UTF-8 (with
//! or without a BOM), UTF-16 with a BOM, GBK / GB18030, Big5, Shift-JIS
//! and EUC-KR, the legacy files Windows Notepad and older editors write for
//! Chinese, Japanese and Korean. The one decoder every reader of a document
//! uses, so a file that opens also searches, indexes and reaches the AI.

use chardetng::{EncodingDetector, Iso2022JpDetection, Utf8Detection};
use encoding_rs::{Encoding, BIG5, EUC_KR, GB18030, GBK, SHIFT_JIS, UTF_16BE, UTF_16LE};

/// How a document's bytes are text. Shape shared with `TextEncoding` in
/// `src/platform/bindings/files.ts`. A BOM is kept in the text as its
/// first character (U+FEFF), so it is written back as it was read.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "lowercase")]
pub enum TextEncoding {
    #[default]
    Utf8,
    Utf16le,
    Utf16be,
    /// Read from a GBK or GB18030 file; written as GB18030, a superset of
    /// GBK in which every character fits.
    Gb18030,
    /// Windows' Chinese "ANSI" (code page 936): GBK with the euro sign as
    /// the single byte 0x80, which GB18030 would write otherwise. Written
    /// as GBK; a character it lacks is refused, never replaced.
    Gbk,
    /// Traditional Chinese (code page 950). Written as Big5; a character it
    /// lacks is refused, never replaced.
    Big5,
    /// Japanese (code page 932). Written as Shift-JIS; a character it lacks
    /// is refused, never replaced.
    Shiftjis,
    /// Korean (code page 949). Written as EUC-KR; a character it lacks is
    /// refused, never replaced.
    EucKr,
}

impl TextEncoding {
    const ALL: [(Self, &'static str); 8] = [
        (Self::Utf8, "utf8"),
        (Self::Utf16le, "utf16le"),
        (Self::Utf16be, "utf16be"),
        (Self::Gb18030, "gb18030"),
        (Self::Gbk, "gbk"),
        (Self::Big5, "big5"),
        (Self::Shiftjis, "shiftjis"),
        (Self::EucKr, "euckr"),
    ];

    /// Its name as serialized: where it travels inside a string.
    pub fn name(self) -> &'static str {
        Self::ALL
            .iter()
            .find(|(e, _)| *e == self)
            .map_or("utf8", |(_, n)| n)
    }

    /// The encoding `name` names, if any.
    pub fn named(name: &str) -> Option<Self> {
        Self::ALL.iter().find(|(_, n)| *n == name).map(|(e, _)| *e)
    }
}

/// Formats that are never text though their start reads as ASCII: never
/// taken for a legacy encoding.
const BINARY_STARTS: [&[u8]; 2] = [b"%PDF-", b"PK\x03\x04"];

/// The Chinese legacy encodings, in the order a file the bytes' statistics
/// don't place is read in: GB18030, which holds every Chinese character,
/// before Windows' GBK.
const CHINESE: [(&Encoding, TextEncoding); 2] =
    [(GB18030, TextEncoding::Gb18030), (GBK, TextEncoding::Gbk)];

/// The other legacy CJK encodings, read only for bytes no Chinese encoding
/// reads at all.
const OTHERS: [(&Encoding, TextEncoding); 3] = [
    (BIG5, TextEncoding::Big5),
    (SHIFT_JIS, TextEncoding::Shiftjis),
    (EUC_KR, TextEncoding::EucKr),
];

/// The legacy encodings `bytes`' statistics point at, in order: the
/// detector's own, and for GBK (GB18030 has no detector of its own) both
/// Chinese ones. Empty for anything it doesn't place among them - a
/// Western single-byte file, say.
fn guessed(bytes: &[u8]) -> Vec<(&'static Encoding, TextEncoding)> {
    if bytes.len() < 2 {
        return Vec::new();
    }
    let mut detector = EncodingDetector::new(Iso2022JpDetection::Deny);
    detector.feed(bytes, true);
    // UTF-8 is tried above, before anything else; ISO-2022-JP is a mail
    // format whose escape sequences a document never holds.
    let encoding = detector.guess(None, Utf8Detection::Deny);
    if encoding == GBK {
        return CHINESE.to_vec();
    }
    OTHERS
        .into_iter()
        .filter(|(decoder, _)| *decoder == encoding)
        .collect()
}

/// `bytes` as text and its encoding: a BOM's, else UTF-8, else a legacy
/// CJK encoding, each only when every byte reads as such and writes back
/// the same; None for anything else (binary). Never lossy: a byte that
/// doesn't decode is no text of ours.
pub fn decode(bytes: &[u8]) -> Option<(String, TextEncoding)> {
    let with_bom = |encoding: &'static Encoding, kind| {
        let (text, malformed) = encoding.decode_without_bom_handling(&bytes[2..]);
        (!malformed).then(|| (format!("\u{FEFF}{text}"), kind))
    };
    match bytes {
        [0xFF, 0xFE, ..] => return with_bom(UTF_16LE, TextEncoding::Utf16le),
        [0xFE, 0xFF, ..] => return with_bom(UTF_16BE, TextEncoding::Utf16be),
        _ => {}
    }
    // A UTF-8 BOM is valid UTF-8: it stays in the text as U+FEFF.
    if let Ok(text) = std::str::from_utf8(bytes) {
        return Some((text.to_string(), TextEncoding::Utf8));
    }
    if bytes.contains(&0) || BINARY_STARTS.iter().any(|s| bytes.starts_with(s)) {
        return None;
    }
    let reads = |(decoder, kind): (&'static Encoding, TextEncoding)| {
        decoder
            .decode_without_bom_handling_and_without_replacement(bytes)
            .filter(|text| encode(text, kind).is_ok_and(|again| again == bytes))
            .map(|text| (text.into_owned(), kind))
    };
    // Legacy text is ambiguous - GB18030 reads nearly any CJK bytes, back
    // to the same bytes - so the bytes' statistics pick the family first:
    // without them every Big5, Shift-JIS and EUC-KR file would read as
    // GB18030 gibberish.
    if let Some(found) = guessed(bytes).into_iter().find_map(reads) {
        return Some(found);
    }
    // Then Chinese, as it always was: GB18030 before GBK, so a plain GBK
    // file (the same bytes in both) stays one every character fits in;
    // Windows' GBK for a euro sign as 0x80.
    if let Some(found) = CHINESE.into_iter().find_map(reads) {
        return Some(found);
    }
    // Bytes a Chinese encoding reads but can't write back the same (A3 A0
    // among them) stay refused, never altered by a save. Only what no
    // Chinese encoding reads at all is tried as Big5, Shift-JIS or EUC-KR.
    if CHINESE.iter().any(|(decoder, _)| {
        decoder
            .decode_without_bom_handling_and_without_replacement(bytes)
            .is_some()
    }) {
        return None;
    }
    OTHERS.into_iter().find_map(reads)
}

/// A far file's bytes as text (a phone's pick, read by its plugin), with
/// its encoding. Shape shared with `DecodedText` in
/// `src/platform/bindings/files.ts`.
#[derive(Clone, Debug, serde::Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct DecodedText {
    pub text: String,
    pub encoding: TextEncoding,
}

/// `base64`'s bytes decoded as a document's: one decoder for every
/// platform, whatever its webview.
pub fn decode_base64(base64: &str) -> Result<DecodedText, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let bytes = STANDARD.decode(base64).map_err(|e| e.to_string())?;
    decode_or_error(&bytes)
        .map(|(text, encoding)| DecodedText { text, encoding })
        .map_err(|e| e.to_string())
}

/// `decode` as a read's error: the one a UTF-8 read gave before.
pub fn decode_or_error(bytes: &[u8]) -> std::io::Result<(String, TextEncoding)> {
    decode(bytes).ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "stream did not contain valid UTF-8",
        )
    })
}

/// The text of the file at `path`, whatever its encoding.
pub fn read_text(path: &std::path::Path) -> std::io::Result<String> {
    decode_or_error(&std::fs::read(path)?).map(|(text, _)| text)
}

/// `text` in `encoding`'s bytes. A leading U+FEFF becomes that
/// encoding's BOM; UTF-16 always has one, the only way it is read. Only
/// GB18030, UTF-8 and UTF-16 hold every character: text in GBK, Big5,
/// Shift-JIS or EUC-KR that one of them lacks is refused
/// (`notInEncoding`), never written with stand-ins, nor in another
/// encoding unasked.
pub fn encode(text: &str, encoding: TextEncoding) -> std::io::Result<Vec<u8>> {
    let bom = if text.starts_with('\u{FEFF}') {
        ""
    } else {
        "\u{FEFF}"
    };
    let utf16 = || bom.encode_utf16().chain(text.encode_utf16());
    Ok(match encoding {
        TextEncoding::Utf8 => text.as_bytes().to_vec(),
        TextEncoding::Utf16le => utf16().flat_map(u16::to_le_bytes).collect(),
        TextEncoding::Utf16be => utf16().flat_map(u16::to_be_bytes).collect(),
        // GB18030 maps every Unicode scalar: never a replacement.
        TextEncoding::Gb18030 => GB18030.encode(text).0.into_owned(),
        TextEncoding::Gbk | TextEncoding::Big5 | TextEncoding::Shiftjis | TextEncoding::EucKr => {
            let encoder = match encoding {
                TextEncoding::Big5 => BIG5,
                TextEncoding::Shiftjis => SHIFT_JIS,
                TextEncoding::EucKr => EUC_KR,
                _ => GBK,
            };
            match encoder.encode(text) {
                (bytes, _, false) => bytes.into_owned(),
                _ => {
                    return Err(std::io::Error::new(
                        std::io::ErrorKind::InvalidData,
                        crate::errors::error("notInEncoding"),
                    ))
                }
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: &str = "# 潮汐\n\n月亮每天两次牵引海水。 Tides 🌊\n";

    #[test]
    fn each_encoding_reads_and_writes_back_the_same_bytes() {
        for (encoding, bom) in [
            (TextEncoding::Utf8, false),
            (TextEncoding::Utf8, true),
            (TextEncoding::Utf16le, true),
            (TextEncoding::Utf16be, true),
            (TextEncoding::Gb18030, false),
        ] {
            let text = if bom {
                format!("\u{FEFF}{TEXT}")
            } else {
                TEXT.to_string()
            };
            let bytes = encode(&text, encoding).unwrap();
            assert_eq!(
                decode(&bytes),
                Some((text.clone(), encoding)),
                "{encoding:?}"
            );
            assert_eq!(encode(&decode(&bytes).unwrap().0, encoding).unwrap(), bytes);
        }
    }

    #[test]
    fn a_gbk_file_reads_as_gb18030() {
        let (gbk, _, _) = encoding_rs::GBK.encode("中文笔记：第一章");
        assert_eq!(
            decode(&gbk),
            Some(("中文笔记：第一章".to_string(), TextEncoding::Gb18030))
        );
        // Saved untouched, the same bytes.
        let (text, encoding) = decode(&gbk).unwrap();
        assert_eq!(encode(&text, encoding).unwrap(), gbk.as_ref());
    }

    #[test]
    fn a_windows_ansi_file_with_a_euro_sign_reads_as_gbk_and_keeps_its_bytes() {
        let bytes = b"price \x80 5";
        assert_eq!(
            decode(bytes),
            Some(("price € 5".to_string(), TextEncoding::Gbk))
        );
        assert_eq!(encode("price € 5", TextEncoding::Gbk).unwrap(), bytes);
        // Chinese and a euro sign, as Notepad saves them as ANSI.
        let (cp936, _, unmappable) = GBK.encode("价格：€5，中文笔记。\r\n");
        assert!(!unmappable);
        assert!(cp936.contains(&0x80));
        let (text, encoding) = decode(&cp936).unwrap();
        assert_eq!(
            (text.as_str(), encoding),
            ("价格：€5，中文笔记。\r\n", TextEncoding::Gbk)
        );
        assert_eq!(encode(&text, encoding).unwrap(), cp936.as_ref());
        // Edited, the euro sign stays one byte.
        let edited = encode(&format!("{text}再加一欧元：€"), encoding).unwrap();
        assert_eq!(edited.last(), Some(&0x80));
    }

    #[test]
    fn big5_shift_jis_and_euc_kr_files_read_as_themselves_and_keep_their_bytes() {
        for (text, encoding) in [
            (
                "# 繁體中文筆記\n\n這是一份用繁體中文寫的筆記，記錄每天的工作。\n",
                TextEncoding::Big5,
            ),
            (
                "# 日本語のテキスト\n\nこれは日本語で書かれたメモです。今日の作業を記録します。\n",
                TextEncoding::Shiftjis,
            ),
            (
                "# 한국어 노트\n\n이것은 한국어로 작성한 메모입니다. 오늘의 작업을 기록합니다.\n",
                TextEncoding::EucKr,
            ),
        ] {
            let bytes = encode(text, encoding).unwrap();
            // GB18030 reads almost any CJK bytes, and writes them back as
            // they were: the statistics have to tell them apart.
            assert!(
                GB18030
                    .decode_without_bom_handling_and_without_replacement(&bytes)
                    .is_some_and(|other| other != text),
                "{encoding:?}"
            );
            assert_eq!(
                decode(&bytes),
                Some((text.to_string(), encoding)),
                "{encoding:?}"
            );
            assert_eq!(encode(&decode(&bytes).unwrap().0, encoding).unwrap(), bytes);
        }
    }

    #[test]
    fn bytes_gb_cannot_read_fall_through_to_shift_jis() {
        // A half-width katakana and a space: no GBK pair has an ASCII
        // space for a trail byte.
        assert_eq!(
            decode(&[0xB1, 0x20]),
            Some(("ｱ ".to_string(), TextEncoding::Shiftjis))
        );
    }

    #[test]
    fn a_character_a_legacy_cjk_encoding_lacks_is_refused_not_replaced() {
        for encoding in [
            TextEncoding::Gbk,
            TextEncoding::Big5,
            TextEncoding::Shiftjis,
            TextEncoding::EucKr,
        ] {
            let err = encode("价格 😀", encoding).unwrap_err();
            assert!(
                crate::errors::is(&err.to_string(), "notInEncoding"),
                "{encoding:?}: {err}"
            );
        }
    }

    #[test]
    fn a_character_gbk_lacks_is_refused_not_replaced() {
        let err = encode("价格 😀", TextEncoding::Gbk).unwrap_err();
        assert!(
            crate::errors::is(&err.to_string(), "notInEncoding"),
            "{err}"
        );
        // Every other encoding holds it.
        for encoding in [
            TextEncoding::Utf8,
            TextEncoding::Utf16le,
            TextEncoding::Gb18030,
        ] {
            assert!(encode("价格 😀", encoding).is_ok());
        }
    }

    #[test]
    fn utf16_bom_bytes_are_written_back() {
        let utf16 = |text, encoding| encode(text, encoding).unwrap();
        assert_eq!(
            utf16("\u{FEFF}a", TextEncoding::Utf16le),
            [0xFF, 0xFE, b'a', 0]
        );
        assert_eq!(
            utf16("\u{FEFF}a", TextEncoding::Utf16be),
            [0xFE, 0xFF, 0, b'a']
        );
        // Text that lost its BOM (an AI's whole new text) still gets one.
        assert_eq!(utf16("a", TextEncoding::Utf16le), [0xFF, 0xFE, b'a', 0]);
    }

    #[test]
    fn binary_is_never_text() {
        // A NUL, a PDF's and a zip's start, a byte GB18030 has no reading of.
        assert_eq!(decode(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\xff"), None);
        assert_eq!(decode(b"%PDF-1.7\n\xe2\xe3\xcf\xd3\n"), None);
        assert_eq!(decode(b"PK\x03\x04\x14\x80"), None);
        assert_eq!(decode(b"abc\xff"), None);
        // Bytes GB18030 and GBK read but write back otherwise: refused,
        // never altered by a save.
        assert_eq!(decode(b"\xa3\xa0"), None);
        // An odd UTF-16 tail doesn't decode either.
        assert_eq!(decode(&[0xFF, 0xFE, b'a']), None);
    }
}
