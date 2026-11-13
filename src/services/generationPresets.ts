export type GenerationPresetConfig = {
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  topP: number;
  presencePenalty: number;
  frequencyPenalty: number;
  seed: number | null;
  contextLength: number;
  enableThinking: boolean;
  webSearch: boolean;
};

export type GenerationPreset = {
  id: string;
  name: string;
  provider: string;
  model: string;
  config: GenerationPresetConfig;
  createdAt: string;
  updatedAt: string;
};

const STORAGE_KEY = "locallm-generation-presets";

export function loadGenerationPresets(): GenerationPreset[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((preset): preset is GenerationPreset => {
      if (!preset || typeof preset !== "object") return false;
      const item = preset as Partial<GenerationPreset>;
      return (
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        typeof item.provider === "string" &&
        typeof item.model === "string" &&
        !!item.config &&
        typeof item.config === "object"
      );
    });
  } catch {
    return [];
  }
}

function persist(presets: GenerationPreset[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
}

export function saveGenerationPreset(
  name: string,
  provider: string,
  model: string,
  config: GenerationPresetConfig,
): GenerationPreset[] {
  const now = new Date().toISOString();
  const presets = loadGenerationPresets();
  const existing = presets.find(
    (preset) => preset.name === name && preset.provider === provider && preset.model === model,
  );
  const next: GenerationPreset = existing
    ? { ...existing, config, updatedAt: now }
    : { id: crypto.randomUUID(), name, provider, model, config, createdAt: now, updatedAt: now };
  const withoutCurrent = presets.filter((preset) => preset.id !== existing?.id);
  const result = [next, ...withoutCurrent];
  persist(result);
  return result;
}

export function deleteGenerationPreset(id: string): GenerationPreset[] {
  const result = loadGenerationPresets().filter((preset) => preset.id !== id);
  persist(result);
  return result;
}
