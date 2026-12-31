import {
  DEFAULT_MATCH_CONFIG,
  SHOP_ITEM_DEFINITIONS,
  SHOP_ITEM_IDS,
  TACTICAL_ITEM_DEFINITIONS,
  normalizeItemInventory,
  type CharacterId,
  type GameRuleMode,
  type PlayerViewState,
  type RoundLimit,
  type ShopItemId,
  type TacticalItemId,
  type TacticalItemInventory,
} from "@skill-poker/game-core";

export const DAILY_CHIPS = 1000;
export const DEFAULT_NICKNAME = "本机牌手";
export const NICKNAME_MAX_LENGTH = 12;

export interface DailyShopPurchases {
  readonly day: string;
  readonly counts: Readonly<Partial<Record<TacticalItemId, number>>>;
}

export interface Profile {
  readonly id: string;
  readonly nickname?: string;
  readonly chips: number;
  readonly lastCheckIn: string | null;
  readonly inventory?: Readonly<Partial<Record<ShopItemId, number>>>;
  readonly shopPurchases?: DailyShopPurchases;
}

export type SetNicknameResult =
  | { readonly ok: true; readonly profile: Profile; readonly nickname: string | null }
  | { readonly ok: false; readonly code: "TOO_LONG"; readonly message: string };

export function normalizeNickname(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function nicknameCharCount(value: string): number {
  return Array.from(value).length;
}

export function getDisplayNickname(profile: Profile): string {
  const clean = normalizeNickname(profile.nickname ?? "");
  if (!clean) return DEFAULT_NICKNAME;
  return Array.from(clean).slice(0, NICKNAME_MAX_LENGTH).join("");
}

export function getMatchPlayerName(profile: Profile, fallback: string): string {
  const clean = normalizeNickname(profile.nickname ?? "");
  if (!clean) return fallback;
  return Array.from(clean).slice(0, NICKNAME_MAX_LENGTH).join("");
}

export function setNickname(profile: Profile, raw: string): SetNicknameResult {
  const clean = normalizeNickname(raw);
  if (!clean) {
    const { nickname: _removed, ...rest } = profile;
    return { ok: true, profile: rest, nickname: null };
  }
  if (nicknameCharCount(clean) > NICKNAME_MAX_LENGTH) {
    return {
      ok: false,
      code: "TOO_LONG",
      message: `昵称最多 ${NICKNAME_MAX_LENGTH} 个字符，请精简后再保存。`,
    };
  }
  return {
    ok: true,
    profile: { ...profile, nickname: clean },
    nickname: clean,
  };
}

export interface RoundRecord {
  readonly hero: CharacterId;
  readonly landlord: boolean;
  readonly won: boolean;
  readonly delta: number;
}

export interface MatchRecord {
  readonly mode: "local" | "online";
  readonly ruleMode?: GameRuleMode;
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
  return SHOP_ITEM_IDS.reduce((sum, id) => sum + inv[id], 0);
}

export function getDailyBoughtCount(profile: Profile, item: ShopItemId, day = localDay()): number {
  if (SHOP_ITEM_DEFINITIONS[item].dailyLimit === null) return 0;
  if (!profile.shopPurchases || profile.shopPurchases.day !== day) return 0;
  const raw = profile.shopPurchases.counts[item as TacticalItemId];
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

export function getDailyRemainingQuota(profile: Profile, item: TacticalItemId, day = localDay()): number {
  const limit = TACTICAL_ITEM_DEFINITIONS[item].dailyLimit;
  return Math.max(0, limit - getDailyBoughtCount(profile, item, day));
}

export function getMaxHoldRemaining(profile: Profile, item: ShopItemId): number {
  const cap = SHOP_ITEM_DEFINITIONS[item].maxHold;
  return Math.max(0, cap - getInventory(profile)[item]);
}

export type BuyShopItemResult =
  | { readonly ok: true; readonly profile: Profile; readonly quantity: number; readonly totalCost: number }
  | {
      readonly ok: false;
      readonly code: "INSUFFICIENT_CHIPS" | "DAILY_LIMIT_REACHED" | "MAX_HOLD_REACHED";
      readonly message: string;
    };

export type BuyTacticalItemResult = BuyShopItemResult;

export function buyShopItem(
  profile: Profile,
  item: ShopItemId,
  quantity = 1,
  day = localDay(),
): BuyShopItemResult {
  const def = SHOP_ITEM_DEFINITIONS[item];
  const currentInv = getInventory(profile);
  const holdRoom = Math.max(0, def.maxHold - currentInv[item]);
  if (holdRoom <= 0) {
    return {
      ok: false,
      code: "MAX_HOLD_REACHED",
      message: `${def.nameZh} 已达最大持有上限 ${def.maxHold}`,
    };
  }

  let qty = Math.max(1, Math.min(Math.floor(quantity) || 1, holdRoom));

  let boughtToday = 0;
  if (def.dailyLimit !== null) {
    boughtToday = getDailyBoughtCount(profile, item, day);
    const remainingDaily = Math.max(0, def.dailyLimit - boughtToday);
    if (remainingDaily <= 0) {
      return {
        ok: false,
        code: "DAILY_LIMIT_REACHED",
        message: `${def.nameZh} 今日限购 ${def.dailyLimit} 个`,
      };
    }
    qty = Math.min(qty, remainingDaily);
  }

  if (def.price > 0) {
    if (profile.chips < def.price) {
      return {
        ok: false,
        code: "INSUFFICIENT_CHIPS",
        message: `筹码不足，需 ${def.price.toLocaleString("zh-CN")} 筹码`,
      };
    }
    const maxAffordable = Math.floor(profile.chips / def.price);
    qty = Math.min(qty, maxAffordable);
  }

  const totalCost = def.price * qty;
  const prevCounts = profile.shopPurchases?.day === day ? profile.shopPurchases.counts : {};
  const nextShopPurchases: DailyShopPurchases | undefined =
    def.dailyLimit !== null
      ? {
          day,
          counts: {
            ...prevCounts,
            [item as TacticalItemId]: boughtToday + qty,
          },
        }
      : profile.shopPurchases;

  const nextProfile: Profile = {
    ...profile,
    chips: profile.chips - totalCost,
    inventory: {
      ...currentInv,
      [item]: Math.min(def.maxHold, currentInv[item] + qty),
    },
    ...(nextShopPurchases ? { shopPurchases: nextShopPurchases } : {}),
  };
  return { ok: true, profile: nextProfile, quantity: qty, totalCost };
}

export function buyTacticalItem(profile: Profile, item: TacticalItemId, day = localDay()): BuyTacticalItemResult {
  return buyShopItem(profile, item, 1, day);
}

/**
 * Records an in-match direct buy & throw of a tactical item: deducts chips and
 * consumes 1 unit of today's daily quota without adding to warehouse stock.
 */
export function recordDirectBuyAndUse(profile: Profile, item: TacticalItemId, day = localDay()): Profile {
  const def = TACTICAL_ITEM_DEFINITIONS[item];
  const boughtToday = getDailyBoughtCount(profile, item, day);
  const prevCounts = profile.shopPurchases?.day === day ? profile.shopPurchases.counts : {};
  return {
    ...profile,
    chips: profile.chips - def.price,
    shopPurchases: {
      day,
      counts: {
        ...prevCounts,
        [item]: Math.min(def.dailyLimit, boughtToday + 1),
      },
    },
  };
}

export function consumeItem(profile: Profile, item: ShopItemId): Profile {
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

export function consumeTacticalItem(profile: Profile, item: ShopItemId): Profile {
  return consumeItem(profile, item);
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

  constructor(
    readonly mode: MatchRecord["mode"],
    readonly limit: RoundLimit,
    readonly ruleMode: GameRuleMode = "skill",
  ) {}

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
      ? { mode: this.mode, ruleMode: this.ruleMode, finishedAt: Date.now(), rounds: this.rounds.slice() }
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
