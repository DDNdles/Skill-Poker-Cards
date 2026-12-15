import type { PhysicalTexture } from "./types.js";

/**
 * Compatibility fallback kept for callers that still request a generated texture.
 * The sample first engine intentionally returns no synthesized audio here.
 */
export class SynthBank {
  constructor(_context: AudioContext) {}

  async prepare(): Promise<void> {}

  get(_name: PhysicalTexture): readonly AudioBuffer[] {
    return [];
  }
}