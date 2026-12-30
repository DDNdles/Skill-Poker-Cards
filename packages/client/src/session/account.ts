import {
  DEFAULT_MATCH_CONFIG,
  TACTICAL_ITEM_DEFINITIONS,
  TACTICAL_ITEM_IDS,
  normalizeItemInventory,
  type CharacterId,
  type PlayerViewState,
  type RoundLimit,
  type TacticalItemId,
  type TacticalItemInventory,
} from "@skill-poker/game-core";

export const DAILY_CHIPS = 1000;

export interface DailyShopPurchases {
  readonly day: string;
  readonly counts: Readonly<Partial<Record<TacticalItemId, number>>>;
}

export interface Profile {
  readonly id: string;
  readonly chips: number;
  readonly lastCheckIn: string | null;
  readonly inventory?: Readonly<Partial<Record<TacticalItemId, number>>>;
  readonly shopPurchases?: DailyShopPurchases;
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

export function getInventory(profile: Profile): TacticalItemInventory {
  return normalizeItemInventory(profile.inventory);
}

export function getTotalInventoryCount(profile: Profile): number {
  const inv = getInventory(profile);
  return TACTICAL_ITEM_IDS.reduce((sum, id) => sum + inv[id], 0);
}

export function getDailyBoughtCount(profile: Profile, item: TacticalItemId, day = localDay()): number {
  if (!profile.shopPurchases || profile.shopPurchases.day !== day) return 0;
  const raw = profile.shopPurchases.counts[item];
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

export function getDailyRemainingQuota(profile: Profile, item: TacticalItemId, day = localDay()): number {
  const limit = TACTICAL_ITEM_DEFINITIONS[item].dailyLimit;
  return Math.max(0, limit - getDailyBoughtCount(profile, item, day));
}

export type BuyTacticalItemResult =
  | { readonly ok: true; readonly profile: Profile }
  | { readonly ok: false; readonly code: "INSUFFICIENT_CHIPS" | "DAILY_LIMIT_REACHED"; readonly message: string };

export function buyTacticalItem(profile: Profile, item: TacticalItemId, day = localDay()): BuyTacticalItemResult {
  const def = TACTICAL_ITEM_DEFINITIONS[item];
  const boughtToday = getDailyBoughtCount(profile, item, day);
  if (boughtToday >= def.dailyLimit) {
    return {
      ok: false,
      code: "DAILY_LIMIT_REACHED",
      message: `【${def.nameZh}】今日限购 ${def.dailyLimit} 个，明天再来吧`,
    };
  }
  if (profile.chips < def.price) {
    return {
      ok: false,
      code: "INSUFFICIENT_CHIPS",
      message: `筹码不足（购买【${def.nameZh}】需要 ${def.price.toLocaleString("zh-CN")} 筹码）`,
    };
  }
  const currentInv = getInventory(profile);
  const prevCounts = profile.shopPurchases?.day === day ? profile.shopPurchases.counts : {};
  const nextProfile: Profile = {
    ...profile,
    chips: profile.chips - def.price,
    inventory: {
      ...currentInv,
      [item]: Math.min(99, currentInv[item] + 1),
    },
    shopPurchases: {
      day,
      counts: {
        ...prevCounts,
        [item]: boughtToday + 1,
      },
    },
  };
  return { ok: true, profile: nextProfile };
}

export function consumeTacticalItem(profile: Profile, item: TacticalItemId): Profile {
  const currentInv = getInventory(profile);
  if (currentInv[item] <= 0) return profile;
  return {
    ...profile,
    inventory: {
      ...currentInv,
      [item]: currentInv[item] - 1,
    },
  };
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
