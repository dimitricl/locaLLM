const isFence = (line: string) => {
  const trimmed = line.trimStart();
  return trimmed.startsWith("```") || trimmed.startsWith("~~~");
};

/** List items, quotes and headings often contain double spaces but are never table rows. */
const isBlockMarker = (line: string) => /^\s*([-*+]\s|\d+[.)]\s|>|#{1,6}\s)/.test(line);

/**
 * Turns whitespace-aligned columns into GFM tables and adds missing header separators.
 * Lines inside code fences are left untouched. Runs in linear time (single fence-tracking pass
 * per step) because it executes on every render of a message.
 */
export function normalizeMarkdown(content: string): string {
  const lines = content.split("\n");

  // Step 1: whitespace-aligned columns -> `| a | b |` rows.
  let inCode = false;
  const normalized = lines.map((line, index) => {
    if (isFence(line)) {
      inCode = !inCode;
      return line;
    }
    if (inCode || isBlockMarker(line) || !line.includes("  ")) return line;
    const columns = line.trim().split(/\s{2,}/);
    if (columns.length < 2) return line;
    const previous = lines[index - 1]?.trim() ?? "";
    const next = lines[index + 1]?.trim() ?? "";
    const isRow = (other: string) => !isBlockMarker(other) && other.includes("  ");
    const looksLikeTable = isRow(previous) || isRow(next);
    return looksLikeTable ? `| ${columns.join(" | ")} |` : line;
  });

  // Step 2: insert the `---` separator row after a table header that lacks one.
  inCode = false;
  return normalized
    .map((line, index) => {
      if (isFence(line)) {
        inCode = !inCode;
        return line;
      }
      if (inCode) return line;
      if (!line.startsWith("| ") || (index > 0 && normalized[index - 1].startsWith("| ")))
        return line;
      const columns = line.split("|").length - 2;
      const next = normalized[index + 1] ?? "";
      return next.startsWith("| ") && !next.includes("---")
        ? `${line}\n| ${Array.from({ length: columns }, () => "---").join(" | ")} |`
        : line;
    })
    .join("\n");
}
