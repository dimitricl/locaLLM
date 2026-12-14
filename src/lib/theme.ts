export const THEME_COLOR_KEYS = ["bg", "surface", "text", "accent", "border"] as const;
export type ThemeColorKey = (typeof THEME_COLOR_KEYS)[number];
export type ThemeColors = Record<ThemeColorKey, string>;
export type CustomTheme = { id: string; name: string; colors: ThemeColors };
export type Theme = "dark" | "light" | "system" | `custom:${string}`;

export const THEME_TEMPLATES: { name: string; colors: ThemeColors }[] = [
  {
    name: "Sombre",
    colors: {
      bg: "#101114",
      surface: "#1b1e25",
      text: "#e8eaf0",
      accent: "#a8e6cf",
      border: "#2d323d",
    },
  },
  {
    name: "Clair",
    colors: {
      bg: "#f4f6f8",
      surface: "#ffffff",
      text: "#20232b",
      accent: "#1f7a5c",
      border: "#d7dce3",
    },
  },
  {
    name: "Océan",
    colors: {
      bg: "#0b1622",
      surface: "#13263a",
      text: "#e3eef8",
      accent: "#5cc8ff",
      border: "#24405c",
    },
  },
  {
    name: "Sépia",
    colors: {
      bg: "#f3ead8",
      surface: "#fbf5e9",
      text: "#3b2f22",
      accent: "#9a4f22",
      border: "#dccbae",
    },
  },
  {
    name: "Catppuccin Latte",
    colors: {
      bg: "#eff1f5",
      surface: "#e6e9ef",
      text: "#4c4f69",
      accent: "#8839ef",
      border: "#ccd0da",
    },
  },
  {
    name: "Catppuccin Frappé",
    colors: {
      bg: "#303446",
      surface: "#414559",
      text: "#c6d0f5",
      accent: "#ca9ee6",
      border: "#51576d",
    },
  },
  {
    name: "Catppuccin Macchiato",
    colors: {
      bg: "#24273a",
      surface: "#363a4f",
      text: "#cad3f5",
      accent: "#c6a0f6",
      border: "#494d64",
    },
  },
  {
    name: "Catppuccin Mocha",
    colors: {
      bg: "#1e1e2e",
      surface: "#313244",
      text: "#cdd6f4",
      accent: "#cba6f7",
      border: "#45475a",
    },
  },
];

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Relative luminance (WCAG) of a `#rrggbb` color. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export const isLightColor = (hex: string) => luminance(hex) > 0.179;

/** Black or white, whichever reads better on the given background. */
export const readableTextOn = (hex: string) => (isLightColor(hex) ? "#101114" : "#ffffff");

/** Reads stored themes, dropping anything malformed instead of failing. */
export function parseCustomThemes(raw: string | null): CustomTheme[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter((item): item is CustomTheme => {
      const theme = item as Partial<CustomTheme> | null;
      return (
        typeof theme?.id === "string" &&
        typeof theme.name === "string" &&
        THEME_COLOR_KEYS.every((key) => HEX_COLOR.test(String(theme.colors?.[key])))
      );
    });
  } catch {
    return [];
  }
}

/** Falls back to dark when the stored choice is unknown or points to a missing custom theme. */
export function restoreTheme(raw: string | null, customThemes: CustomTheme[]): Theme {
  if (raw === "light" || raw === "system") return raw;
  const custom = customThemes.find((item) => raw === `custom:${item.id}`);
  return custom ? `custom:${custom.id}` : "dark";
}
