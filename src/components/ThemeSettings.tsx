import type { useAppController } from "../hooks/useAppController";
import { THEME_TEMPLATES, type Theme, type ThemeColorKey } from "../lib/theme";

const COLOR_LABELS: Record<ThemeColorKey, string> = {
  bg: "Fond",
  surface: "Panneaux",
  text: "Texte",
  accent: "Accent",
  border: "Bordures",
};

export function ThemeSettings({ c }: { c: ReturnType<typeof useAppController> }) {
  const { theme, setTheme, customThemes, activeCustomTheme: active } = c;
  return (
    <div className="theme-editor">
      <label>
        Thème
        <select value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
          <option value="dark">Sombre</option>
          <option value="light">Clair</option>
          <option value="system">Système</option>
          {customThemes.map((item) => (
            <option key={item.id} value={`custom:${item.id}`}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <div className="preset-actions">
        <span>Nouveau thème à partir de :</span>
        {THEME_TEMPLATES.map((template) => (
          <button
            type="button"
            key={template.name}
            onClick={() => c.addCustomTheme(template.name, template.colors)}
          >
            {template.name}
          </button>
        ))}
      </div>
      {active && (
        <>
          <label>
            Nom du thème
            <input
              value={active.name}
              onChange={(event) => c.updateCustomTheme(active.id, { name: event.target.value })}
            />
          </label>
          <div className="theme-colors">
            {(Object.keys(COLOR_LABELS) as ThemeColorKey[]).map((key) => (
              <label key={key}>
                {COLOR_LABELS[key]}
                <input
                  type="color"
                  value={active.colors[key]}
                  onChange={(event) =>
                    c.updateCustomTheme(active.id, {
                      colors: { ...active.colors, [key]: event.target.value },
                    })
                  }
                />
              </label>
            ))}
          </div>
          <div className="preset-actions">
            <button type="button" onClick={() => c.deleteCustomTheme(active.id)}>
              Supprimer ce thème
            </button>
          </div>
        </>
      )}
    </div>
  );
}
