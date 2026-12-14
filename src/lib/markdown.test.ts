import { describe, expect, it } from "vitest";
import { normalizeMarkdown } from "./markdown";

describe("normalizeMarkdown", () => {
  it("leaves plain prose untouched", () => {
    expect(normalizeMarkdown("hello world\nsecond line")).toBe("hello world\nsecond line");
  });

  it("converts whitespace-aligned columns to a GFM table with a separator", () => {
    const out = normalizeMarkdown("Name  Age\nAda  36");
    expect(out).toBe("| Name | Age |\n| --- | --- |\n| Ada | 36 |");
  });

  it("does not touch content inside code fences", () => {
    const code = "```\na  b\nc  d\n```";
    expect(normalizeMarkdown(code)).toBe(code);
  });

  it("keeps lists, quotes and headings that use double spaces", () => {
    const list = "*   **A:** one\n*   **B:** two\n\n1.  first\n2.  second\n> a  b\n## c  d";
    expect(normalizeMarkdown(list)).toBe(list);
  });

  it("does not turn a single sentence with a double space into a table", () => {
    expect(normalizeMarkdown("Bonjour.  Voici la suite.")).toBe("Bonjour.  Voici la suite.");
  });

  it("stays fast on very long messages", () => {
    const long = Array.from({ length: 20000 }, (_, i) => `line ${i}`).join("\n");
    const start = performance.now();
    normalizeMarkdown(long);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
