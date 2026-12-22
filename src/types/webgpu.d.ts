/**
 * Minimal WebGPU typings.
 *
 * The TypeScript DOM library does not yet ship `navigator.gpu`, and pulling in
 * the full experimental @webgpu/types package for two property reads is not
 * worth the dependency. These declarations cover exactly what this app calls.
 */

export {};

declare global {
  interface GPUAdapter {
    readonly features: Set<string>;
    readonly limits: Record<string, number>;
    requestAdapterInfo?(): Promise<{ vendor?: string; architecture?: string; device?: string; description?: string }>;
    requestDevice(descriptor?: { requiredFeatures?: string[] }): Promise<GPUDevice>;
  }

  interface GPUDevice {
    readonly lost: Promise<{ reason: string; message: string }>;
    destroy(): void;
  }

  interface Navigator {
    readonly gpu?: {
      requestAdapter(options?: { powerPreference?: 'low-power' | 'high-performance' }): Promise<GPUAdapter | null>;
      getPreferredCanvasFormat?(): string;
    };
  }
}
