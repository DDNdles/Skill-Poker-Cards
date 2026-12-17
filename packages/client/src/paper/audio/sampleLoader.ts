import { AUDIO_ASSET_MANIFEST, resolveAudioAssetUrl } from "./manifest.js";
import type { AudioAssetKey } from "./types.js";

const INSTRUMENT_SAMPLE_KEYS = new Set<string>([
  "harp_samples",
  "brass",
  "pizzicato",
  "harpsichord",
  "vibes",
  "violin",
  "marimba",
  "bassoon",
  "clarinet",
]);

function yieldToMain(): Promise<void> {
  const sched = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sched && typeof sched.yield === "function") {
    return sched.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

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

  private orderedEntries(): [AudioAssetKey, readonly string[]][] {
    const core: [AudioAssetKey, readonly string[]][] = [];
    const instruments: [AudioAssetKey, readonly string[]][] = [];
    for (const [rawName, files] of Object.entries(AUDIO_ASSET_MANIFEST)) {
      if (!isAudioAssetKey(rawName) || !files || files.length === 0) continue;
      if (INSTRUMENT_SAMPLE_KEYS.has(rawName)) {
        instruments.push([rawName, files]);
      } else {
        core.push([rawName, files]);
      }
    }
    return [...core, ...instruments];
  }

  private async fetchAll(): Promise<void> {
    const paths = this.orderedEntries().flatMap(([, files]) => files);
    const BATCH = 6;
    for (let i = 0; i < paths.length; i += BATCH) {
      const slice = paths.slice(i, i + BATCH);
      await Promise.all(
        slice.map(async (path) => {
          if (this.bytes.has(path)) return;
          try {
            const response = await fetch(resolveAudioAssetUrl(path));
            if (response.ok) this.bytes.set(path, await response.arrayBuffer());
          } catch {
            // Missing optional recordings remain silent until their source is available.
          }
        }),
      );
      if (i + BATCH < paths.length) await yieldToMain();
    }
  }

  private async decode(context: AudioContext): Promise<void> {
    await this.prefetchBytes();
    const entries = this.orderedEntries();
    let decodedInSlice = 0;
    for (const [name, files] of entries) {
      const buffers: AudioBuffer[] = [];
      for (const path of files) {
        const encoded = this.bytes.get(path);
        if (!encoded) continue;
        try {
          const buf = await context.decodeAudioData(encoded.slice(0));
          buffers.push(buf);
        } catch {
          // Skip undecodable optional sample.
        }
        decodedInSlice += 1;
        if (decodedInSlice >= 4) {
          decodedInSlice = 0;
          await yieldToMain();
        }
      }
      if (buffers.length > 0) this.samples.set(name, buffers);
    }
  }
}

function isAudioAssetKey(value: string): value is AudioAssetKey {
  return Object.hasOwn(AUDIO_ASSET_MANIFEST, value);
}
