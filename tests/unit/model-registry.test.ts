import { describe, expect, it } from 'vitest';
import { MODEL_REGISTRY, defaultModelFor, getModel, modelsByTask } from '@/core/ai/model-registry/models';

describe('model registry', () => {
  it('exposes only verified entries', () => {
    expect(MODEL_REGISTRY.length).toBeGreaterThan(0);

    for (const model of MODEL_REGISTRY) {
      expect(model.id).toMatch(/^[\w.-]+\/[\w.-]+$/);
      expect(model.license.length).toBeGreaterThan(0);
      expect(model.licenseUrl).toMatch(/^https:\/\/huggingface\.co\//);
      expect(model.onnxBytes).toBeGreaterThan(0);
      expect(model.contextTokens).toBeGreaterThan(0);
      expect(['q4f16', 'q8', 'fp16']).toContain(model.dtype);
    }
  });

  it('has exactly one default per verified task', () => {
    for (const task of ['text-generation', 'embeddings'] as const) {
      const defaults = modelsByTask(task).filter((model) => model.isDefault);
      expect(defaults).toHaveLength(1);
    }
  });

  it('defaults summarisation to SmolLM2 360M with Apache-2.0', () => {
    const model = defaultModelFor('text-generation');
    expect(model.id).toBe('HuggingFaceTB/SmolLM2-360M-Instruct');
    expect(model.license).toBe('Apache-2.0');
    expect(model.dtype).toBe('q4f16');
    expect(model.contextTokens).toBe(8192);
  });

  it('keeps the 135M fallback available for low-memory devices', () => {
    const fallback = getModel('HuggingFaceTB/SmolLM2-135M-Instruct');
    expect(fallback).toBeDefined();
    expect(fallback?.isDefault).toBe(false);
    expect(fallback?.onnxBytes).toBeLessThan(
      getModel('HuggingFaceTB/SmolLM2-360M-Instruct')!.onnxBytes,
    );
  });

  it('returns undefined for an unknown id', () => {
    expect(getModel('nobody/nothing')).toBeUndefined();
  });

  it('keeps the embeddings model small', () => {
    const embedder = defaultModelFor('embeddings');
    expect(embedder.id).toBe('Xenova/all-MiniLM-L6-v2');
    expect(embedder.onnxBytes).toBeLessThan(30_000_000);
  });
});
