import { useEffect, useState } from "react";
import {
  THEME_COLOR_KEYS,
  isLightColor,
  parseCustomThemes,
  readableTextOn,
  restoreTheme,
  type CustomTheme,
  type Theme,
  type ThemeColors,
} from "../lib/theme";

const THEME_KEY = "locallm-theme";
const CUSTOM_THEMES_KEY = "locallm-custom-themes";

export function useTheme() {
  const [customThemes, setCustomThemes] = useState<CustomTheme[]>(() =>
    parseCustomThemes(localStorage.getItem(CUSTOM_THEMES_KEY)),
  );
  const [theme, setTheme] = useState<Theme>(() =>
    restoreTheme(localStorage.getItem(THEME_KEY), customThemes),
  );
  const activeCustomTheme = customThemes.find((item) => theme === `custom:${item.id}`);

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      for (const key of [...THEME_COLOR_KEYS, "accent-contrast"]) {
        root.style.removeProperty(`--${key}`);
      }
      root.style.removeProperty("color-scheme");
      delete root.dataset.scheme;

      if (activeCustomTheme) {
        const { colors } = activeCustomTheme;
        const scheme = isLightColor(colors.bg) ? "light" : "dark";
        root.dataset.theme = "custom";
        root.dataset.scheme = scheme;
        root.style.setProperty("color-scheme", scheme);
        for (const key of THEME_COLOR_KEYS) root.style.setProperty(`--${key}`, colors[key]);
        root.style.setProperty("--accent-contrast", readableTextOn(colors.accent));
        return;
      }
      const isLight = theme === "light" || (theme === "system" && !media.matches);
      root.dataset.theme = isLight ? "light" : "dark";
    };
    applyTheme();
    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [theme, activeCustomTheme]);

  useEffect(() => {
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(CUSTOM_THEMES_KEY, JSON.stringify(customThemes));
  }, [customThemes]);

  const addCustomTheme = (baseName: string, colors: ThemeColors) => {
    const id = crypto.randomUUID();
    setCustomThemes((themes) => {
      const copies = themes.filter((item) => item.name.startsWith(baseName)).length;
      const name = copies ? `${baseName} ${copies + 1}` : baseName;
      return [...themes, { id, name, colors: { ...colors } }];
    });
    setTheme(`custom:${id}`);
  };

  const updateCustomTheme = (id: string, patch: Partial<Omit<CustomTheme, "id">>) =>
    setCustomThemes((themes) =>
      themes.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );

  const deleteCustomTheme = (id: string) => {
    setCustomThemes((themes) => themes.filter((item) => item.id !== id));
    setTheme("dark");
  };

  return {
    theme,
    setTheme,
    customThemes,
    activeCustomTheme,
    addCustomTheme,
    updateCustomTheme,
    deleteCustomTheme,
  };
}
