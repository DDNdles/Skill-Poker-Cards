import type { AudioAssetKey } from "./types.js";

/**
 * Add local recordings here when the matching files exist under public/audio.
 * Empty entries are intentionally omitted so development builds never fetch
 * unregistered files.
 */
export const AUDIO_ASSET_MANIFEST: Readonly<Partial<Record<AudioAssetKey, readonly string[]>>> =
  Object.freeze({});

export function resolveAudioAssetUrl(assetPath: string): string {
  const normalizedPath = assetPath.replace(/^\/+/, "");
  return new URL(`${import.meta.env.BASE_URL}${normalizedPath}`, window.location.href).toString();
}
