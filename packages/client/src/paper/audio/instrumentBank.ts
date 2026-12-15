import type { AudioAssetKey } from "./types.js";
import { SampleLoader } from "./sampleLoader.js";

export type LocalInstrument = "harp" | "brass" | "pizzicato";

const INSTRUMENT_KEYS: Readonly<Record<LocalInstrument, AudioAssetKey>> = {
  harp: "harp_samples",
  brass: "brass",
  pizzicato: "pizzicato",
};

export class InstrumentBank {
  constructor(private readonly samples: SampleLoader) {}

  get(name: LocalInstrument): readonly AudioBuffer[] {
    return this.samples.get(INSTRUMENT_KEYS[name]);
  }
}
