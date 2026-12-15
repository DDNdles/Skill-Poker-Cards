import { AUDIO_ASSET_MANIFEST, resolveAudioAssetUrl } from "./manifest.js";
import type { AudioAssetKey } from "./types.js";

export class SampleLoader {
  private readonly samples = new Map<AudioAssetKey, readonly AudioBuffer[]>();
  private readonly bytes = new Map<string, ArrayBuffer>();
  private prefetchPromise: Promise<void> | null = null;
  private decodePromise: Promise<void> | null = null;

  get registeredCount(): number {
    return Object.values(AUDIO_ASSET_MANIFEST).reduce(
      (total, files) => total + (files?.length ?? 0),
      0,
    );
  }

  get loadedCount(): number {
    return [...this.samples.values()].reduce((total, buffers) => total + buffers.length, 0);
  }

  prefetchBytes(): Promise<void> {
    if (this.prefetchPromise) return this.prefetchPromise;
    this.prefetchPromise = this.fetchAll();
    return this.prefetchPromise;
  }

  decodeAll(context: AudioContext): Promise<void> {
    if (this.decodePromise) return this.decodePromise;
    this.decodePromise = this.decode(context);
    return this.decodePromise;
  }

  get(name: AudioAssetKey): readonly AudioBuffer[] {
    return this.samples.get(name) ?? [];
  }

  private async fetchAll(): Promise<void> {
    const files = Object.values(AUDIO_ASSET_MANIFEST).flatMap((paths) => paths ?? []);
    await Promise.all(
      files.map(async (path) => {
        try {
          const response = await fetch(resolveAudioAssetUrl(path));
          if (response.ok) this.bytes.set(path, await response.arrayBuffer());
        } catch {
          // Missing optional recordings remain silent until their source is available.
        }
      }),
    );
  }

  private async decode(context: AudioContext): Promise<void> {
    await this.prefetchBytes();
    const entries = Object.entries(AUDIO_ASSET_MANIFEST);
    await Promise.all(
      entries.map(async ([rawName, files]) => {
        if (!isAudioAssetKey(rawName) || !files) return;
        const decoded = await Promise.all(
          files.map(async (path) => {
            const encoded = this.bytes.get(path);
            if (!encoded) return null;
            try {
              return await context.decodeAudioData(encoded.slice(0));
            } catch {
              return null;
            }
          }),
        );
        const buffers = decoded.filter((buffer): buffer is AudioBuffer => buffer !== null);
        if (buffers.length > 0) this.samples.set(rawName, buffers);
      }),
    );
  }
}

function isAudioAssetKey(value: string): value is AudioAssetKey {
  return Object.hasOwn(AUDIO_ASSET_MANIFEST, value);
}
