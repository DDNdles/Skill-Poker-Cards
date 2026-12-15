import { AUDIO_ASSET_MANIFEST, resolveAudioAssetUrl } from "./manifest.js";
import type { AudioAssetKey } from "./types.js";

export class SampleLoader {
  private readonly samples = new Map<AudioAssetKey, readonly AudioBuffer[]>();
  private loadPromise: Promise<void> | null = null;

  constructor(private readonly context: AudioContext) {}

  get registeredCount(): number {
    return Object.values(AUDIO_ASSET_MANIFEST).reduce(
      (total, files) => total + (files?.length ?? 0),
      0,
    );
  }

  get loadedCount(): number {
    return [...this.samples.values()].reduce((total, buffers) => total + buffers.length, 0);
  }

  async loadRegisteredSamples(): Promise<void> {
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.loadAll();
    return this.loadPromise;
  }

  get(name: AudioAssetKey): readonly AudioBuffer[] {
    return this.samples.get(name) ?? [];
  }

  private async loadAll(): Promise<void> {
    const entries = Object.entries(AUDIO_ASSET_MANIFEST);
    await Promise.all(
      entries.map(async ([rawName, files]) => {
        if (!isAudioAssetKey(rawName)) return;
        if (!files || files.length === 0) return;
        const decoded: AudioBuffer[] = [];
        for (const file of files) {
          try {
            const response = await fetch(resolveAudioAssetUrl(file));
            if (!response.ok) continue;
            const encoded = await response.arrayBuffer();
            decoded.push(await this.context.decodeAudioData(encoded));
          } catch {
            // A bad optional recording falls back to the built-in physical synth.
          }
        }
        if (decoded.length > 0) this.samples.set(rawName, decoded);
      }),
    );
  }
}

function isAudioAssetKey(name: string): name is AudioAssetKey {
  return Object.hasOwn(AUDIO_ASSET_MANIFEST, name);
}
