import { describe, expect, it } from "vitest";
import { THEME_TEMPLATES, parseCustomThemes, readableTextOn, restoreTheme } from "./theme";

describe("parseCustomThemes", () => {
  const valid = { id: "a", name: "Mine", colors: THEME_TEMPLATES[0].colors };

  it("keeps valid themes and drops malformed ones", () => {
    const bad = { id: "b", name: "Bad", colors: { ...valid.colors, accent: "red; x" } };
    expect(parseCustomThemes(JSON.stringify([valid, bad, null]))).toEqual([valid]);
  });

  it("returns nothing for missing or corrupted data", () => {
    expect(parseCustomThemes(null)).toEqual([]);
    expect(parseCustomThemes("{oops")).toEqual([]);
    expect(parseCustomThemes("{}")).toEqual([]);
  });
});

describe("readableTextOn", () => {
  it("picks a contrasting text color", () => {
    expect(readableTextOn("#a8e6cf")).toBe("#101114");
    expect(readableTextOn("#1f7a5c")).toBe("#ffffff");
  });
});

describe("restoreTheme", () => {
  it("keeps known choices and falls back to dark otherwise", () => {
    const mine = { id: "a", name: "Mine", colors: THEME_TEMPLATES[0].colors };
    expect(restoreTheme("system", [])).toBe("system");
    expect(restoreTheme("custom:a", [mine])).toBe("custom:a");
    expect(restoreTheme("custom:gone", [mine])).toBe("dark");
    expect(restoreTheme(null, [])).toBe("dark");
  });
});
