import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteGenerationPreset,
  loadGenerationPresets,
  saveGenerationPreset,
  type GenerationPresetConfig,
} from "./generationPresets";

const config: GenerationPresetConfig = {
  systemPrompt: "",
  temperature: 0.7,
  maxTokens: 512,
  topP: 1,
  presencePenalty: 0,
  frequencyPenalty: 0,
  seed: null,
  contextLength: 4096,
  enableThinking: false,
  webSearch: false,
};

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  });
});

describe("generation presets", () => {
  it("returns [] for missing or corrupted storage", () => {
    expect(loadGenerationPresets()).toEqual([]);
    localStorage.setItem("locallm-generation-presets", "{not json");
    expect(loadGenerationPresets()).toEqual([]);
  });

  it("filters out malformed entries", () => {
    localStorage.setItem("locallm-generation-presets", JSON.stringify([{ id: 1 }, null, "x"]));
    expect(loadGenerationPresets()).toEqual([]);
  });

  it("saves, updates in place by name+provider+model, and deletes", () => {
    const first = saveGenerationPreset("fast", "ollama", "qwen3", config);
    expect(first).toHaveLength(1);
    const updated = saveGenerationPreset("fast", "ollama", "qwen3", {
      ...config,
      temperature: 0.1,
    });
    expect(updated).toHaveLength(1);
    expect(updated[0].id).toBe(first[0].id);
    expect(updated[0].config.temperature).toBe(0.1);
    const two = saveGenerationPreset("fast", "mlx", "qwen3", config);
    expect(two).toHaveLength(2);
    expect(deleteGenerationPreset(first[0].id)).toHaveLength(1);
  });
});
