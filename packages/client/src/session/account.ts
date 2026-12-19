import { DEFAULT_MATCH_CONFIG, type CharacterId, type PlayerViewState, type RoundLimit } from "@skill-poker/game-core";

export const DAILY_CHIPS = 1000;

export interface Profile {
  readonly id: string;
  readonly chips: number;
  readonly lastCheckIn: string | null;
}

export interface RoundRecord {
  readonly hero: CharacterId;
  readonly landlord: boolean;
  readonly won: boolean;
  readonly delta: number;
}

export interface MatchRecord {
  readonly mode: "local" | "online";
  readonly finishedAt: number;
  readonly rounds: readonly RoundRecord[];
}

export function localDay(date = new Date()): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");
}

export function checkIn(profile: Profile, day = localDay()): Profile {
  if (profile.lastCheckIn && profile.lastCheckIn >= day) return profile;
  return { ...profile, lastCheckIn: day, chips: profile.chips + DAILY_CHIPS };
}

export function tally(rounds: readonly RoundRecord[]) {
  return {
    wins: rounds.filter(r => r.won).length,
    delta: rounds.reduce((sum, r) => sum + r.delta, 0),
  };
}

/** One per live game. Ready/leave messages can repeat the same round_end snapshot. */
export class StandardMatch {
  readonly rounds: RoundRecord[] = [];

  constructor(readonly mode: MatchRecord["mode"], readonly limit: RoundLimit) {}

  get complete(): boolean {
    return this.rounds.length === this.limit;
  }

  settle(view: Pick<PlayerViewState, "phase" | "settlement" | "roundNumber" | "viewerSeat" | "landlordSeat" | "seats">) {
    if (view.phase !== "round_end" || !view.settlement || this.complete || view.roundNumber !== this.rounds.length + 1) return;
    const me = view.viewerSeat;
    const landlord = me === view.landlordSeat;
    const delta = view.settlement.deltas[me];
    this.rounds.push({
      hero: view.seats[me].characterId, landlord, delta,
      won: view.settlement.winnerSide === (landlord ? "landlord" : "farmers"),
    });
    const record: MatchRecord | undefined = this.complete
      ? { mode: this.mode, finishedAt: Date.now(), rounds: this.rounds.slice() }
      : undefined;
    return { delta, record };
  }
}

function openAccount(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("skill-poker-device", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("profile");
      request.result.createObjectStore("matches", { autoIncrement: true });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

/** One browser profile per origin. Serialize balance changes across tabs in IndexedDB. */
export class DeviceAccount {
  private readonly database = openAccount().catch(() => null);
  private readonly unsaved: MatchRecord[] = [];
  temporary = false;
  profile: Profile = {
    id: Array.from(crypto.getRandomValues(new Uint8Array(6)), n => n.toString(16).padStart(2, "0")).join("").toUpperCase(),
    chips: DEFAULT_MATCH_CONFIG.startingScore,
    lastCheckIn: null,
  };

  async update(change: (current: Profile) => Profile = p => p, record?: MatchRecord): Promise<Profile> {
    const db = await this.database;
    if (db && !this.temporary) {
      try {
        this.profile = await new Promise<Profile>((resolve, reject) => {
          const tx = db.transaction(["profile", "matches"], "readwrite");
          const profiles = tx.objectStore("profile");
          const request = profiles.get("device");
          let next: Profile;
          request.onsuccess = () => {
            next = change(request.result ?? this.profile);
            if (next !== request.result) profiles.put(next, "device");
            if (record) tx.objectStore("matches").add(record);
          };
          tx.oncomplete = () => resolve(next);
          tx.onabort = () => reject(tx.error);
        });
        return this.profile;
      } catch {
        // Storage may be disabled or full. Keep the session playable and flag unsaved progress.
      }
    }
    this.temporary = true;
    this.profile = change(this.profile);
    if (record) this.unsaved.unshift(record);
    return this.profile;
  }

  async history(): Promise<MatchRecord[]> {
    const db = await this.database;
    if (!db) return this.unsaved;
    const saved = await new Promise<MatchRecord[]>((resolve, reject) => {
      const request = db.transaction("matches").objectStore("matches").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return [...this.unsaved, ...saved.reverse()];
  }
}
