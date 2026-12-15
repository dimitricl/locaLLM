//! Pure passage chunking, vector helpers and ranking (BM25, rank fusion) used by `documents`.

pub(crate) const MAX_RETRIEVED_CHARS: usize = 12_000;
pub(crate) const TOP_PASSAGES: usize = 6;

/// Split `text` into passages of about `target` characters, overlapping by `overlap` characters and
/// preferring to break at a newline, a sentence end or a space. Works on `char` boundaries.
pub(crate) fn chunk_text(text: &str, target: usize, overlap: usize) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    let mut chunks = Vec::new();
    let mut start = 0;
    while start < chars.len() {
        let mut end = (start + target).min(chars.len());
        if end < chars.len() {
            let floor = start + target / 2;
            let mut cut = None;
            let mut index = end;
            while index > floor {
                let current = chars[index - 1];
                let boundary = current == '\n'
                    || (current.is_whitespace()
                        && index >= 2
                        && matches!(chars[index - 2], '.' | '!' | '?' | ';'));
                if boundary {
                    cut = Some(index);
                    break;
                }
                index -= 1;
            }
            if cut.is_none() {
                cut = (floor + 1..=end)
                    .rev()
                    .find(|&i| chars[i - 1].is_whitespace());
            }
            if let Some(cut) = cut {
                end = cut;
            }
        }
        let piece: String = chars[start..end].iter().collect();
        let piece = piece.trim();
        if !piece.is_empty() {
            chunks.push(piece.to_string());
        }
        if end >= chars.len() {
            break;
        }
        start = end.saturating_sub(overlap).max(start + 1);
    }
    chunks
}

pub(crate) fn vector_to_blob(vector: &[f32]) -> Vec<u8> {
    vector
        .iter()
        .flat_map(|value| value.to_le_bytes())
        .collect()
}

pub(crate) fn blob_to_vector(blob: &[u8]) -> Vec<f32> {
    let (words, _) = blob.as_chunks::<4>();
    words.iter().map(|word| f32::from_le_bytes(*word)).collect()
}

#[derive(Debug, Clone)]
pub(crate) struct Passage {
    pub(crate) document_id: String,
    pub(crate) document: String,
    pub(crate) index: usize,
    pub(crate) total: usize,
    pub(crate) text: String,
    pub(crate) embedding: Option<Vec<f32>>,
}

pub(crate) fn cosine_similarity(left: &[f32], right: &[f32]) -> f32 {
    let (dot, left_norm, right_norm) =
        left.iter().zip(right).fold((0.0, 0.0, 0.0), |acc, (a, b)| {
            (acc.0 + a * b, acc.1 + a * a, acc.2 + b * b)
        });
    if left_norm == 0.0 || right_norm == 0.0 {
        0.0
    } else {
        dot / (left_norm.sqrt() * right_norm.sqrt())
    }
}

const STOPWORDS: &[&str] = &[
    "les", "des", "une", "est", "que", "qui", "dans", "pour", "pas", "sur", "par", "avec", "son",
    "ses", "aux", "ont", "sont", "ces", "cet", "cette", "mais", "ou", "et", "the", "and", "for",
    "are", "was", "with", "that", "this", "from", "what", "quel", "quelle", "quels", "quelles",
    "comment", "peux", "peut", "fait", "faire", "dit", "donne",
];

pub(crate) fn fold_char(c: char) -> char {
    match c {
        'à' | 'â' | 'ä' => 'a',
        'é' | 'è' | 'ê' | 'ë' => 'e',
        'î' | 'ï' => 'i',
        'ô' | 'ö' => 'o',
        'ù' | 'û' | 'ü' => 'u',
        'ç' => 'c',
        other => other,
    }
}

pub(crate) fn tokenize(text: &str) -> Vec<String> {
    text.to_lowercase()
        .chars()
        .map(fold_char)
        .collect::<String>()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|token| token.chars().count() >= 3 && !STOPWORDS.contains(token))
        .map(|token| {
            if token.chars().count() > 3 && token.ends_with('s') {
                token[..token.len() - 1].to_string()
            } else {
                token.to_string()
            }
        })
        .collect()
}

/// BM25 score of each passage for the query; 0.0 means no query term occurs in the passage.
pub(crate) fn bm25_scores(passages: &[Passage], query: &str) -> Vec<f32> {
    let terms: std::collections::HashSet<String> = tokenize(query).into_iter().collect();
    let tokenized: Vec<Vec<String>> = passages.iter().map(|p| tokenize(&p.text)).collect();
    let count = passages.len() as f32;
    let average = (tokenized.iter().map(Vec::len).sum::<usize>() as f32 / count.max(1.0)).max(1.0);
    let (k1, b) = (1.5_f32, 0.75_f32);
    let mut scores = vec![0.0_f32; passages.len()];
    for term in &terms {
        let containing = tokenized.iter().filter(|t| t.contains(term)).count() as f32;
        if containing == 0.0 {
            continue;
        }
        let idf = ((count - containing + 0.5) / (containing + 0.5) + 1.0).ln();
        for (score, tokens) in scores.iter_mut().zip(&tokenized) {
            let frequency = tokens.iter().filter(|token| *token == term).count() as f32;
            if frequency > 0.0 {
                let length = tokens.len() as f32;
                *score += idf * frequency * (k1 + 1.0)
                    / (frequency + k1 * (1.0 - b + b * length / average));
            }
        }
    }
    scores
}

pub(crate) fn format_context(passages: &[&Passage]) -> String {
    let mut result = String::new();
    for passage in passages {
        let header = format!(
            "\n--- {} (passage {}/{}) ---\n",
            passage.document,
            passage.index + 1,
            passage.total
        );
        let remaining = MAX_RETRIEVED_CHARS.saturating_sub(result.chars().count());
        if remaining <= header.chars().count() + 1 {
            break;
        }
        result.push_str(&header);
        result.extend(
            passage
                .text
                .chars()
                .take(remaining - header.chars().count() - 1),
        );
        result.push('\n');
    }
    result
}

/// Reciprocal rank fusion of the semantic scores (all passages) and the BM25 scores (only the
/// passages sharing a word with the query). Returns strictly positive scores.
pub(crate) fn fuse_rankings(semantic: &[f32], keyword: &[f32]) -> Vec<f32> {
    const RRF_K: f32 = 60.0;
    let ranks = |scores: &[f32], keep: fn(f32) -> bool| -> Vec<Option<usize>> {
        let mut order: Vec<usize> = (0..scores.len()).filter(|&i| keep(scores[i])).collect();
        order.sort_by(|&a, &b| {
            scores[b]
                .partial_cmp(&scores[a])
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        let mut ranks = vec![None; scores.len()];
        for (rank, index) in order.into_iter().enumerate() {
            ranks[index] = Some(rank);
        }
        ranks
    };
    let semantic_ranks = ranks(semantic, |_| true);
    let keyword_ranks = ranks(keyword, |score| score > 0.0);
    (0..semantic.len())
        .map(|i| {
            let term = |rank: Option<usize>| rank.map_or(0.0, |r| 1.0 / (RRF_K + r as f32 + 1.0));
            term(semantic_ranks[i]) + term(keyword_ranks[i])
        })
        .collect()
}

pub(crate) fn top_by_score<'a>(passages: &'a [Passage], scores: &[f32]) -> Vec<&'a Passage> {
    let mut ranked: Vec<(f32, &Passage)> = scores
        .iter()
        .copied()
        .zip(passages)
        .filter(|(score, _)| *score > 0.0)
        .collect();
    ranked.sort_by(|a, b| {
        b.0.partial_cmp(&a.0)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.1.document_id.cmp(&b.1.document_id))
            .then_with(|| a.1.index.cmp(&b.1.index))
    });
    ranked
        .into_iter()
        .take(TOP_PASSAGES)
        .map(|(_, passage)| passage)
        .collect()
}
