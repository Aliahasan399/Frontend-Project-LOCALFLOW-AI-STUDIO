/**
 * Capability detection.
 *
 * The presence of `navigator.gpu` does not mean a model will run, so this
 * module only reports what the browser actually exposes. The AI worker performs
 * the real proof: an adapter request and a successful model initialisation.
 */

export interface BrowserCapabilities {
  secureContext: boolean;
  webgpuApi: boolean;
  wasm: boolean;
  simd: boolean;
  isMobile: boolean;
  deviceMemoryGb: number | null;
  hardwareConcurrency: number | null;
}

const SIMD_TEST = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15,
  253, 98, 11,
]);

export function hasWasmSimd(): boolean {
  try {
    return WebAssembly.validate(SIMD_TEST);
  } catch {
    return false;
  }
}

export function detectCapabilities(): BrowserCapabilities {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const memory = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;

  return {
    secureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
    webgpuApi: typeof navigator !== 'undefined' && 'gpu' in navigator,
    wasm: typeof WebAssembly === 'object',
    simd: hasWasmSimd(),
    isMobile: /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent),
    deviceMemoryGb: memory,
    hardwareConcurrency: navigator.hardwareConcurrency || null,
  };
}

/**
 * Asks the browser for a WebGPU adapter. A returned adapter is a much stronger
 * signal than `'gpu' in navigator`, but still not a guarantee the model runs.
 */
export async function probeWebGpuAdapter(): Promise<boolean> {
  const gpu = navigator.gpu;
  if (!gpu) return false;
  try {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
    return adapter !== null;
  } catch {
    return false;
  }
}

export function selectInitialBackend(capabilities: BrowserCapabilities): 'webgpu' | 'wasm' {
  if (capabilities.webgpuApi && capabilities.secureContext) return 'webgpu';
  if (capabilities.wasm) return 'wasm';
  return 'wasm';
}
