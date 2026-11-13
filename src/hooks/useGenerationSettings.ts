import { useState } from "react";
import type { GenerationOptions } from "../services/mlx";
import {
  deleteGenerationPreset,
  loadGenerationPresets,
  saveGenerationPreset,
  type GenerationPreset,
} from "../services/generationPresets";
import type { GenerationConfig, Provider } from "../types";

export function useGenerationSettings(selectedProvider: Provider, selectedModel: string) {
  const [generationConfig, setGenerationConfig] = useState<GenerationConfig>(() => {
    const saved = localStorage.getItem("locallm-generation-config");
    const parsed = saved ? (JSON.parse(saved) as GenerationConfig) : null;
    return parsed
      ? {
          ...parsed,
          topP: parsed.topP ?? 1,
          presencePenalty: parsed.presencePenalty ?? 0,
          frequencyPenalty: parsed.frequencyPenalty ?? 0,
          seed: parsed.seed ?? null,
          contextLength: parsed.contextLength ?? 4096,
          maxTokens: parsed.maxTokens === 300 ? 800 : parsed.maxTokens,
        }
      : {
          systemPrompt:
            "Tu es un assistant technique spécialisé en informatique et réseaux. Réponds exclusivement en français. Sois précis et techniquement correct.",
          temperature: 0,
          maxTokens: 800,
          topP: 1,
          presencePenalty: 0,
          frequencyPenalty: 0,
          seed: null,
          contextLength: 4096,
          enableThinking: false,
          webSearch: false,
        };
  });
  const [generationPresets, setGenerationPresets] = useState<GenerationPreset[]>(() =>
    loadGenerationPresets(),
  );
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [presetName, setPresetName] = useState("");

  const generationOptions: GenerationOptions = {
    system_prompt: generationConfig.systemPrompt,
    temperature: generationConfig.temperature,
    max_tokens: generationConfig.maxTokens,
    top_p: generationConfig.topP,
    presence_penalty: generationConfig.presencePenalty,
    frequency_penalty: generationConfig.frequencyPenalty,
    seed: generationConfig.seed ?? undefined,
    context_length: generationConfig.contextLength,
    enable_thinking: generationConfig.enableThinking,
  };
  const applyPreset = (preset: "precise" | "creative" | "code") => {
    const presets: Record<typeof preset, Partial<GenerationConfig>> = {
      precise: {
        temperature: 0.1,
        topP: 0.9,
        presencePenalty: 0,
        frequencyPenalty: 0,
        maxTokens: 800,
      },
      creative: {
        temperature: 0.8,
        topP: 0.95,
        presencePenalty: 0.2,
        frequencyPenalty: 0.1,
        maxTokens: 1000,
      },
      code: {
        temperature: 0.2,
        topP: 0.9,
        presencePenalty: 0,
        frequencyPenalty: 0,
        maxTokens: 1200,
      },
    };
    const next = { ...generationConfig, ...presets[preset] };
    setGenerationConfig(next);
    localStorage.setItem("locallm-generation-config", JSON.stringify(next));
  };
  const matchingPresets = generationPresets.filter(
    (preset) => preset.provider === selectedProvider && preset.model === selectedModel,
  );
  const applySavedPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    const preset = generationPresets.find((item) => item.id === presetId);
    if (preset) {
      setGenerationConfig(preset.config);
      setPresetName(preset.name);
    }
  };
  const saveAsGenerationPreset = () => {
    const name = presetName.trim();
    if (!name || !selectedModel) return;
    const next = saveGenerationPreset(name, selectedProvider, selectedModel, generationConfig);
    setGenerationPresets(next);
    const saved = next.find(
      (preset) =>
        preset.name === name &&
        preset.provider === selectedProvider &&
        preset.model === selectedModel,
    );
    if (saved) setSelectedPresetId(saved.id);
  };
  const removeSelectedGenerationPreset = () => {
    if (!selectedPresetId) return;
    setGenerationPresets(deleteGenerationPreset(selectedPresetId));
    setSelectedPresetId("");
    setPresetName("");
  };

  return {
    generationConfig,
    setGenerationConfig,
    generationPresets,
    setGenerationPresets,
    selectedPresetId,
    setSelectedPresetId,
    presetName,
    setPresetName,
    generationOptions,
    applyPreset,
    matchingPresets,
    applySavedPreset,
    saveAsGenerationPreset,
    removeSelectedGenerationPreset,
  };
}
