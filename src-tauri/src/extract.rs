//! Text extraction for imported documents: PDF, Office/OpenDocument, spreadsheets, HTML, RTF,
//! EPUB and any plain-text-like file. Everything runs locally; nothing leaves the machine.

use std::io::{Cursor, Read};

pub const MAX_FILE_BYTES: usize = 50 * 1024 * 1024;
/// Extracted text is truncated (not rejected) beyond this size.
pub const MAX_TEXT_BYTES: usize = 2 * 1024 * 1024;
/// Upper bound for a single decompressed zip entry (zip-bomb guard).
const MAX_ENTRY_BYTES: u64 = 64 * 1024 * 1024;

fn extension(name: &str) -> String {
    name.rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .unwrap_or_default()
}

/// Extract readable text from `bytes`, dispatching on the file extension (with magic-byte checks).
pub fn extract_text(name: &str, bytes: &[u8]) -> Result<String, String> {
    if bytes.is_empty() {
        return Err("Le fichier est vide".into());
    }
    if bytes.len() > MAX_FILE_BYTES {
        return Err("Le fichier dépasse la limite de 50 Mio".into());
    }
    let ext = extension(name);
    let text = if bytes.starts_with(b"%PDF") || ext == "pdf" {
        extract_pdf(bytes)?
    } else if matches!(ext.as_str(), "xlsx" | "xlsm" | "xlsb" | "xls" | "ods") {
        extract_spreadsheet(bytes)?
    } else if ext == "docx" || ext == "dotx" {
        extract_zip_xml(bytes, |n| n == "word/document.xml")?
    } else if ext == "pptx" {
        extract_zip_xml(bytes, |n| {
            n.starts_with("ppt/slides/slide") && n.ends_with(".xml")
        })?
    } else if matches!(ext.as_str(), "odt" | "odp" | "ott") {
        extract_zip_xml(bytes, |n| n == "content.xml")?
    } else if ext == "epub" {
        extract_zip_xml(bytes, |n| {
            n.ends_with(".xhtml") || n.ends_with(".html") || n.ends_with(".htm")
        })?
    } else if matches!(ext.as_str(), "html" | "htm" | "xhtml") {
        html_to_text(&decode_text(bytes)?)
    } else if ext == "rtf" || bytes.starts_with(b"{\\rtf") {
        rtf_to_text(&decode_text(bytes)?)
    } else if is_image(&ext) {
        return Err(
            "Les images ne sont pas supportées (pas d'OCR) : utilise un fichier texte, PDF ou Office"
                .into(),
        );
    } else {
        decode_text(bytes)?
    };
    let text = normalize_whitespace(&text);
    if text.trim().is_empty() {
        return Err("Aucun texte extractible (document vide ou scanné ?)".into());
    }
    Ok(truncate(text))
}

fn is_image(ext: &str) -> bool {
    matches!(
        ext,
        "png" | "jpg" | "jpeg" | "gif" | "bmp" | "tiff" | "tif" | "webp" | "heic" | "ico"
    )
}

fn truncate(mut text: String) -> String {
    if text.len() > MAX_TEXT_BYTES {
        let mut end = MAX_TEXT_BYTES;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        text.truncate(end);
        text.push_str("\n[… texte tronqué …]");
    }
    text
}

fn normalize_whitespace(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut blank = 0;
    for line in text.replace("\r\n", "\n").replace('\r', "\n").lines() {
        let line = line.trim_end();
        if line.is_empty() {
            blank += 1;
            if blank > 1 {
                continue;
            }
        } else {
            blank = 0;
        }
        out.push_str(line);
        out.push('\n');
    }
    out.trim().to_string()
}

/// Decode text files: UTF-8 (BOM tolerated), UTF-16 with BOM, else Latin-1 if it looks textual.
fn decode_text(bytes: &[u8]) -> Result<String, String> {
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        return Ok(decode_utf16(rest, u16::from_le_bytes));
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        return Ok(decode_utf16(rest, u16::from_be_bytes));
    }
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    if let Ok(text) = std::str::from_utf8(bytes) {
        if text.contains('\0') {
            return Err("Fichier binaire non supporté".into());
        }
        return Ok(text.to_string());
    }
    let sample = &bytes[..bytes.len().min(8192)];
    let control = sample
        .iter()
        .filter(|b| **b < 0x20 && !matches!(**b, b'\n' | b'\r' | b'\t' | 0x0c))
        .count();
    if control > 0 {
        return Err("Fichier binaire non supporté".into());
    }
    Ok(bytes.iter().map(|b| *b as char).collect())
}

fn decode_utf16(bytes: &[u8], read: fn([u8; 2]) -> u16) -> String {
    let (pairs, _) = bytes.as_chunks::<2>();
    let units: Vec<u16> = pairs.iter().map(|pair| read(*pair)).collect();
    String::from_utf16_lossy(&units)
}

fn extract_pdf(bytes: &[u8]) -> Result<String, String> {
    pdf_extract::extract_text_from_mem(bytes)
        .map_err(|error| format!("PDF illisible (chiffré ou corrompu ?) : {error}"))
}

fn extract_spreadsheet(bytes: &[u8]) -> Result<String, String> {
    use calamine::{Reader, open_workbook_auto_from_rs};
    let mut workbook = open_workbook_auto_from_rs(Cursor::new(bytes.to_vec()))
        .map_err(|error| format!("Classeur illisible : {error}"))?;
    let mut out = String::new();
    for name in workbook.sheet_names().to_vec() {
        let Ok(range) = workbook.worksheet_range(&name) else {
            continue;
        };
        out.push_str(&format!("## Feuille : {name}\n"));
        for row in range.rows() {
            let cells: Vec<String> = row.iter().map(|cell| cell.to_string()).collect();
            if cells.iter().all(|cell| cell.is_empty()) {
                continue;
            }
            out.push_str(&cells.join("\t"));
            out.push('\n');
        }
        out.push('\n');
        if out.len() > MAX_TEXT_BYTES {
            break;
        }
    }
    Ok(out)
}

/// Read XML entries of a zip container (docx, pptx, odt, epub…) and flatten them to text.
fn extract_zip_xml(bytes: &[u8], wanted: impl Fn(&str) -> bool) -> Result<String, String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))
        .map_err(|error| format!("Archive illisible : {error}"))?;
    let mut names: Vec<String> = archive
        .file_names()
        .filter_map(|name| name.ok().map(|name| name.into_owned()))
        .filter(|name| wanted(name))
        .collect();
    // slide2 before slide10
    names.sort_by_key(|name| {
        let digits: String = name.chars().filter(char::is_ascii_digit).collect();
        (digits.parse::<u64>().unwrap_or(0), name.clone())
    });
    if names.is_empty() {
        return Err("Aucun contenu texte trouvé dans ce document".into());
    }
    let mut out = String::new();
    for name in names {
        let mut entry = archive
            .by_name(&name)
            .map_err(|error| format!("Entrée illisible : {error}"))?;
        let mut xml = String::new();
        entry
            .by_ref()
            .take(MAX_ENTRY_BYTES)
            .read_to_string(&mut xml)
            .map_err(|error| format!("Contenu illisible : {error}"))?;
        out.push_str(&xml_to_text(&xml));
        out.push('\n');
        if out.len() > MAX_TEXT_BYTES {
            break;
        }
    }
    Ok(out)
}

/// Strip tags from (X)HTML/OOXML/ODF, turning paragraph-like boundaries into newlines.
pub fn xml_to_text(xml: &str) -> String {
    let mut out = String::with_capacity(xml.len() / 2);
    let mut rest = xml;
    while let Some(start) = rest.find('<') {
        out.push_str(&decode_entities(&rest[..start]));
        let after = &rest[start + 1..];
        let Some(end) = after.find('>') else {
            rest = "";
            break;
        };
        let closing = after.starts_with('/');
        let tag = after[..end].trim_start_matches('/').to_ascii_lowercase();
        let name = tag
            .split(|c: char| c.is_whitespace() || c == '/')
            .next()
            .unwrap_or("");
        match (name, closing) {
            (
                "w:p" | "a:p" | "text:p" | "text:h" | "w:tr" | "p" | "div" | "li" | "tr" | "h1"
                | "h2" | "h3" | "h4" | "h5" | "h6",
                true,
            ) => out.push('\n'),
            ("br" | "w:br" | "text:line-break", false) => out.push('\n'),
            ("w:tab" | "text:tab", false) | ("w:tc" | "td" | "th", true) => out.push('\t'),
            _ => {}
        }
        rest = &after[end + 1..];
    }
    out.push_str(&decode_entities(rest));
    out
}

fn decode_entities(text: &str) -> String {
    if !text.contains('&') {
        return text.to_string();
    }
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(pos) = rest.find('&') {
        out.push_str(&rest[..pos]);
        let tail = &rest[pos + 1..];
        let decoded = tail.find(';').filter(|end| *end <= 10).and_then(|end| {
            let entity = &tail[..end];
            let ch = match entity {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                "nbsp" => Some(' '),
                _ => entity.strip_prefix('#').and_then(|num| {
                    match num.strip_prefix(['x', 'X']) {
                        Some(hex) => u32::from_str_radix(hex, 16).ok(),
                        None => num.parse().ok(),
                    }
                    .and_then(char::from_u32)
                }),
            };
            ch.map(|ch| (ch, end))
        });
        match decoded {
            Some((ch, end)) => {
                out.push(ch);
                rest = &tail[end + 1..];
            }
            None => {
                out.push('&');
                rest = tail;
            }
        }
    }
    out.push_str(rest);
    out
}

/// Byte offset of the next `<tag` opening in `lower`, ignoring longer names (`<header` vs `<head`).
fn find_open_tag(lower: &str, tag: &str) -> Option<usize> {
    let needle = format!("<{tag}");
    let mut from = 0;
    while let Some(offset) = lower[from..].find(&needle) {
        let start = from + offset;
        let after = lower.as_bytes().get(start + needle.len()).copied();
        if matches!(
            after,
            None | Some(b'>' | b'/' | b' ' | b'\t' | b'\n' | b'\r')
        ) {
            return Some(start);
        }
        from = start + needle.len();
    }
    None
}

pub(crate) fn html_to_text(html: &str) -> String {
    let mut cleaned = html.to_string();
    for tag in ["script", "style", "noscript", "head"] {
        loop {
            let lower = cleaned.to_ascii_lowercase();
            let Some(start) = find_open_tag(&lower, tag) else {
                break;
            };
            let end = lower[start..]
                .find(&format!("</{tag}>"))
                .map(|offset| start + offset + tag.len() + 3)
                .unwrap_or(cleaned.len());
            cleaned.replace_range(start..end, "");
        }
    }
    xml_to_text(&cleaned)
}

fn rtf_to_text(rtf: &str) -> String {
    let mut out = String::new();
    let mut depth = 0usize;
    let mut skip_depth: Option<usize> = None;
    let mut chars = rtf.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            '{' => depth += 1,
            '}' => {
                if skip_depth == Some(depth) {
                    skip_depth = None;
                }
                depth = depth.saturating_sub(1);
            }
            '\\' => {
                let Some(&next) = chars.peek() else { break };
                if matches!(next, '\\' | '{' | '}') {
                    chars.next();
                    if skip_depth.is_none() {
                        out.push(next);
                    }
                } else if matches!(next, '\n' | '\r') {
                    // A backslash before a line break is an RTF paragraph break.
                    chars.next();
                    if skip_depth.is_none() {
                        out.push('\n');
                    }
                } else if next == '\'' {
                    chars.next();
                    let hex: String = chars.by_ref().take(2).collect();
                    if skip_depth.is_none()
                        && let Ok(byte) = u8::from_str_radix(&hex, 16)
                    {
                        out.push(byte as char);
                    }
                } else if next == '*' {
                    chars.next();
                    skip_depth.get_or_insert(depth);
                } else {
                    let mut word = String::new();
                    while let Some(&c) = chars.peek() {
                        if c.is_ascii_alphabetic() {
                            word.push(c);
                            chars.next();
                        } else {
                            break;
                        }
                    }
                    while let Some(&c) = chars.peek() {
                        if c.is_ascii_digit() || c == '-' {
                            chars.next();
                        } else {
                            break;
                        }
                    }
                    if chars.peek() == Some(&' ') {
                        chars.next();
                    }
                    if skip_depth.is_none() {
                        match word.as_str() {
                            "par" | "line" => out.push('\n'),
                            "tab" => out.push('\t'),
                            "fonttbl" | "colortbl" | "stylesheet" | "info" | "pict" => {
                                skip_depth.get_or_insert(depth);
                            }
                            _ => {}
                        }
                    }
                }
            }
            '\r' | '\n' => {}
            _ => {
                if skip_depth.is_none() {
                    out.push(ch);
                }
            }
        }
    }
    out
}

#[tauri::command]
pub async fn extract_document_text(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Corps de requête invalide : octets attendus".into());
    };
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|value| value.to_str().ok())
        .map(|value| {
            urlencoding::decode(value)
                .map(|s| s.into_owned())
                .unwrap_or_default()
        })
        .unwrap_or_default();
    let bytes = bytes.clone();
    // Parsers can panic on malformed input; isolate that from the app.
    tauri::async_runtime::spawn_blocking(move || {
        std::panic::catch_unwind(|| extract_text(&name, &bytes))
            .unwrap_or_else(|_| Err("Ce document n'a pas pu être lu (fichier corrompu ?)".into()))
    })
    .await
    .map_err(|error| format!("Extraction interrompue : {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn plain_text_utf8_and_latin1() {
        assert_eq!(extract_text("a.txt", "héllo".as_bytes()).unwrap(), "héllo");
        assert_eq!(extract_text("a.txt", &[0x68, 0xe9]).unwrap(), "hé");
    }

    #[test]
    fn rejects_binary_and_images() {
        assert!(extract_text("a.bin", &[0, 1, 2, 3, 255, 0]).is_err());
        assert!(extract_text("a.png", b"\x89PNG").is_err());
        assert!(extract_text("a.txt", b"").is_err());
    }

    #[test]
    fn html_ignores_scripts_and_decodes_entities() {
        let html = "<html><head><title>T</title></head><body><script>x()</script><p>A &amp; B</p><p>C</p></body></html>";
        assert_eq!(extract_text("a.html", html.as_bytes()).unwrap(), "A & B\nC");
    }

    #[test]
    fn html_header_element_does_not_swallow_the_page() {
        let text = html_to_text(
            "<html><head><title>t</title></head><body><header>Menu</header><p>Corps</p></body></html>",
        );
        assert!(text.contains("Menu") && text.contains("Corps"), "{text}");
        assert!(!text.contains('<'), "{text}");
    }

    #[test]
    fn rtf_text_is_extracted() {
        let rtf = r"{\rtf1\ansi{\fonttbl{\f0 Arial;}}Hello\par World \'e9}";
        assert_eq!(
            extract_text("a.rtf", rtf.as_bytes()).unwrap(),
            "Hello\nWorld é"
        );
    }

    #[test]
    fn rtf_backslash_newline_is_paragraph() {
        let rtf = "{\\rtf1\\ansi A\\\nB}";
        assert_eq!(extract_text("a.rtf", rtf.as_bytes()).unwrap(), "A\nB");
    }

    #[test]
    fn docx_paragraphs_are_extracted() {
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut writer = zip::ZipWriter::new(&mut buffer);
            writer
                .start_file(
                    "word/document.xml",
                    zip::write::SimpleFileOptions::default(),
                )
                .unwrap();
            writer
                .write_all(
                    b"<w:document><w:body><w:p><w:r><w:t>Un</w:t></w:r></w:p><w:p><w:r><w:t>Deux &amp; trois</w:t></w:r></w:p></w:body></w:document>",
                )
                .unwrap();
            writer.finish().unwrap();
        }
        assert_eq!(
            extract_text("a.docx", buffer.get_ref()).unwrap(),
            "Un\nDeux & trois"
        );
    }

    #[test]
    fn long_text_is_truncated() {
        let big = "a".repeat(MAX_TEXT_BYTES + 100);
        let out = extract_text("a.txt", big.as_bytes()).unwrap();
        assert!(out.ends_with("[… texte tronqué …]"));
    }
}
