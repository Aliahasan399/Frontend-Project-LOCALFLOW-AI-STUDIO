/**
 * Model asset cache inspection.
 *
 * Transformers.js stores downloaded model files in the browser Cache API.
 * The browser owns that storage: it can evict entries at any time, and the
 * application cannot pin them without the Storage API. This module reads what
 * is actually present instead of trusting a local "downloaded" flag.
 */

export interface CacheInspection {
  status: 'complete' | 'partial' | 'empty' | 'unavailable';
  fileCount: number;
  /** Sum of Content-Length headers where the cache exposes them. */
  knownBytes: number;
  /** True when at least one expected ONNX weight file is present. */
  hasWeights: boolean;
  cacheNames: string[];
}

const WEIGHT_FILE = /\.onnx$/i;

function expectedFiles(modelId: string): string[] {
  // The files we know Transformers.js requests for a causal LM.
  return [
    'config.json',
    'generation_config.json',
    'tokenizer.json',
    'tokenizer_config.json',
    'special_tokens_map.json',
    'onnx/model_q4f16.onnx',
  ].map((file) => `${modelId}/${file}`);
}

export async function inspectModelCache(modelId: string): Promise<CacheInspection> {
  if (typeof caches === 'undefined') {
    return { status: 'unavailable', fileCount: 0, knownBytes: 0, hasWeights: false, cacheNames: [] };
  }

  let cacheNames: string[];
  try {
    cacheNames = await caches.keys();
  } catch {
    return { status: 'unavailable', fileCount: 0, knownBytes: 0, hasWeights: false, cacheNames: [] };
  }

  const expected = expectedFiles(modelId);
  const found = new Set<string>();
  let knownBytes = 0;
  let hasWeights = false;

  for (const name of cacheNames) {
    let cache: Cache;
    try {
      cache = await caches.open(name);
    } catch {
      continue;
    }

    let requests: readonly Request[];
    try {
      requests = await cache.keys();
    } catch {
      continue;
    }

    for (const request of requests) {
      const url = request.url;
      if (!url.includes(modelId)) continue;

      const match = expected.find((suffix) => url.includes(suffix));
      if (!match) continue;

      found.add(match);
      if (WEIGHT_FILE.test(url)) hasWeights = true;

      try {
        const response = await cache.match(request);
        const length = response?.headers.get('content-length');
        if (length) knownBytes += Number(length) || 0;
      } catch {
        // Header access failing is not fatal; the file is still on disk.
      }
    }
  }

  const fileCount = found.size;
  const status: CacheInspection['status'] =
    fileCount === 0 ? 'empty' : fileCount >= expected.length && hasWeights ? 'complete' : 'partial';

  return { status, fileCount, knownBytes, hasWeights, cacheNames };
}

/** Removes every cached response belonging to a model. Returns the count removed. */
export async function purgeModelCache(modelId: string): Promise<number> {
  if (typeof caches === 'undefined') return 0;

  let removed = 0;
  const names = await caches.keys();

  for (const name of names) {
    const cache = await caches.open(name);
    const requests = await cache.keys();

    for (const request of requests) {
      if (!request.url.includes(modelId)) continue;
      if (await cache.delete(request)) removed += 1;
    }
  }

  return removed;
}

/** Rough size of all LocalFlow model caches, for the privacy screen. */
export async function totalModelCacheBytes(): Promise<number | null> {
  if (typeof caches === 'undefined') return null;
  let total = 0;
  let anyHeader = false;

  for (const name of await caches.keys()) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      if (!/huggingface\.co/.test(request.url)) continue;
      const response = await cache.match(request);
      const length = response?.headers.get('content-length');
      if (length) {
        total += Number(length) || 0;
        anyHeader = true;
      }
    }
  }

  return anyHeader ? total : null;
}
