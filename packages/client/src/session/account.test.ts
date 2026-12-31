import { describe, expect, it } from "vitest";
import {
  createGameState, dispatch, projectStateForSeat, standardRoundLimit,
  type GameCommand, type GameState, type RoundLimit,
} from "@skill-poker/game-core";
import {
  buyShopItem,
  buyTacticalItem,
  checkIn,
  consumeItem,
  consumeTacticalItem,
  DEFAULT_NICKNAME,
  DeviceAccount,
  getDailyRemainingQuota,
  getDisplayNickname,
  getInventory,
  getMatchPlayerName,
  localDay,
  NICKNAME_MAX_LENGTH,
  normalizeNickname,
  recordDirectBuyAndUse,
  setNickname,
  StandardMatch,
  tally,
  type Profile,
} from "./account.js";
import { LocalSessionAdapter } from "./localAdapter.js";

function act(state: GameState, action: GameCommand): GameState {
  const result = dispatch(state, action);
  if (!result.ok) throw new Error(result.error?.message);
  return result.state;
}

describe("device balance", () => {
  it("starts at 1000 and credits one bonus per local date, including across midnight", () => {
    const account = new DeviceAccount();
    const first = localDay(new Date(2026, 0, 31, 23, 59));
    expect(first).toBe("2026-01-31");
    expect(account.profile.chips).toBe(1000);
    const credited = checkIn(account.profile, first);
    expect(credited.chips).toBe(2000);
    expect(checkIn(credited, first)).toBe(credited);
    expect(checkIn(credited, localDay(new Date(2026, 1, 1))).chips).toBe(3000);
    expect(checkIn({ ...account.profile, chips: -1400 }, first).chips).toBe(-400);
  });

  it("opens a playable local draft at zero or below", async () => {
    for (const startingChips of [0, -100]) {
      const local = new LocalSessionAdapter();
      let seen = false;
      local.subscribe({
        onEvents: () => {},
        onSnapshot(view) {
          expect(view.phase).toBe("hero_draft");
          expect(view.roundLimit).toBe(10);
          expect(view.seats[0].score).toBe(startingChips);
          seen = true;
        },
      });
      await local.connect({ startingChips, roundLimit: 10 });
      await local.disconnect();
      expect(seen).toBe(true);
    }
  });
});

describe("standard matches", () => {
  it("normalizes unsupported values to the default", () => {
    expect([0, 1, 5, 10, 20, 21, "10", undefined].map(standardRoundLimit)).toEqual([5, 5, 5, 10, 20, 5, 5, 5]);
  });

  it.each([5, 10, 20] as const)("records exactly one %i-round match and rejects extra rounds", (limit: RoundLimit) => {
    const host = new StandardMatch("local", limit);
    const guest = new StandardMatch("online", limit);
    let state = createGameState({ config: { roundLimit: limit } });
    for (let i = 1; i <= limit; i++) {
      state = act(state, { type: i === 1 ? "start_round" : "rematch", skipDraft: true });
      expect(host.settle(projectStateForSeat(state, 0))).toBeUndefined();
      for (const seat of [0, 1, 2] as const) state = act(state, { type: "confirm_intro", seat });
      for (const seat of [0, 1, 2] as const) state = act(state, { type: "place_bid", seat, bid: seat ? 0 : 6 });
      state = act(state, { type: "surrender", seat: 0 });
      const view = projectStateForSeat(state, 0);
      expect(view.roundLimit).toBe(limit);
      const settlement = host.settle(view);
      expect(settlement?.delta).toBe(-240);
      expect(host.settle(view)).toBeUndefined();
      const other = guest.settle(projectStateForSeat(state, 2));
      expect(other?.delta).toBe(120);
      if (i === limit) {
        expect(other?.record?.mode).toBe("online");
        expect(settlement?.record?.rounds).toHaveLength(limit);
        expect(tally(host.rounds)).toEqual({ delta: -240 * limit, wins: 0 });
        expect(tally(guest.rounds)).toEqual({ delta: 120 * limit, wins: limit });
      } else {
        expect(settlement?.record).toBeUndefined();
        expect(other?.record).toBeUndefined();
      }
    }
    expect(host.complete).toBe(true);
    expect(dispatch(state, { type: "rematch" }).error?.code).toBe("MATCH_FINISHED");
    expect(dispatch(state, { type: "start_round" }).error?.code).toBe("MATCH_FINISHED");
  });
});

describe("shop and warehouse persistence", () => {
  it("enforces item pricing, daily 3-per-item quota, midnight reset, and inventory consumption", () => {
    const day1 = "2026-12-30";
    const day2 = "2026-12-31";
    let profile: Profile = { id: "SHOP01", chips: 10000, lastCheckIn: null };

    // Buy 3x fog_of_war (2000 each -> 6000 spent)
    for (let i = 0; i < 3; i += 1) {
      const res = buyTacticalItem(profile, "fog_of_war", day1);
      expect(res.ok).toBe(true);
      if (res.ok) profile = res.profile;
    }
    expect(profile.chips).toBe(4000);
    expect(getInventory(profile).fog_of_war).toBe(3);
    expect(getDailyRemainingQuota(profile, "fog_of_war", day1)).toBe(0);

    // 4th purchase same day rejected
    const fourth = buyTacticalItem(profile, "fog_of_war", day1);
    expect(fourth.ok).toBe(false);
    if (!fourth.ok) expect(fourth.code).toBe("DAILY_LIMIT_REACHED");

    // Buy 2x dayun_truck (1500 each -> 3000 spent, 1000 left)
    for (let i = 0; i < 2; i += 1) {
      const res = buyTacticalItem(profile, "dayun_truck", day1);
      expect(res.ok).toBe(true);
      if (res.ok) profile = res.profile;
    }
    expect(profile.chips).toBe(1000);
    expect(getInventory(profile).dayun_truck).toBe(2);

    // Insufficient chips for zhang_xuefeng (2000)
    const poor = buyTacticalItem(profile, "zhang_xuefeng", day1);
    expect(poor.ok).toBe(false);
    if (!poor.ok) expect(poor.code).toBe("INSUFFICIENT_CHIPS");

    // Next day resets daily quota to 3
    expect(getDailyRemainingQuota(profile, "fog_of_war", day2)).toBe(3);
    profile = { ...profile, chips: 5000 };
    const nextDayBuy = buyTacticalItem(profile, "fog_of_war", day2);
    expect(nextDayBuy.ok).toBe(true);
    if (nextDayBuy.ok) {
      profile = nextDayBuy.profile;
      expect(getInventory(profile).fog_of_war).toBe(4);
      expect(getDailyRemainingQuota(profile, "fog_of_war", day2)).toBe(2);
    }

    // Consuming decrements cleanly and clamps at 0
    profile = consumeTacticalItem(profile, "dayun_truck");
    expect(getInventory(profile).dayun_truck).toBe(1);
    profile = consumeTacticalItem(profile, "troublemaker");
    expect(getInventory(profile).troublemaker).toBe(0);
  });

  it("supports egg (free) & cappuccino (10) in shop with max hold 99 (no daily limit) and direct-buy tracking", () => {
    const day = "2026-12-31";
    // Even with negative chips, free eggs can be acquired up to maxHold 99
    let profile: Profile = { id: "SHOP02", chips: -50, lastCheckIn: null };
    const eggBulk = buyShopItem(profile, "egg", 99, day);
    expect(eggBulk.ok).toBe(true);
    if (eggBulk.ok) {
      profile = eggBulk.profile;
      expect(eggBulk.quantity).toBe(99);
      expect(eggBulk.totalCost).toBe(0);
      expect(getInventory(profile).egg).toBe(99);
    }

    // 100th egg rejected due to maxHold 99
    const eggOver = buyShopItem(profile, "egg", 1, day);
    expect(eggOver.ok).toBe(false);
    if (!eggOver.ok) expect(eggOver.code).toBe("MAX_HOLD_REACHED");

    // Using 1 egg frees up 1 slot immediately (not blocked by any daily cap)
    profile = consumeItem(profile, "egg");
    expect(getInventory(profile).egg).toBe(98);
    const eggRefill = buyShopItem(profile, "egg", 10, day);
    expect(eggRefill.ok).toBe(true);
    if (eggRefill.ok) {
      profile = eggRefill.profile;
      expect(eggRefill.quantity).toBe(1);
      expect(getInventory(profile).egg).toBe(99);
    }

    // Cappuccino costs 10 each, max hold 99, no daily cap
    profile = { ...profile, chips: 1000 };
    const cap50 = buyShopItem(profile, "cappuccino", 50, day);
    expect(cap50.ok).toBe(true);
    if (cap50.ok) {
      profile = cap50.profile;
      expect(profile.chips).toBe(500);
      expect(getInventory(profile).cappuccino).toBe(50);
    }
    const capMore = buyShopItem(profile, "cappuccino", 60, day);
    expect(capMore.ok).toBe(true);
    if (capMore.ok) {
      profile = capMore.profile;
      expect(capMore.quantity).toBe(49);
      expect(getInventory(profile).cappuccino).toBe(99);
      expect(profile.chips).toBe(10);
    }

    // Direct buy & use deducts chips and increments daily tactical quota without adding stock
    profile = { ...profile, chips: 3000 };
    profile = recordDirectBuyAndUse(profile, "dayun_truck", day);
    expect(profile.chips).toBe(1500);
    expect(getInventory(profile).dayun_truck).toBe(0);
    expect(getDailyRemainingQuota(profile, "dayun_truck", day)).toBe(2);
  });
});

describe("custom nickname", () => {
  it("normalizes, validates length, persists, and resets to default", () => {
    let profile: Profile = { id: "NICK01", chips: 1000, lastCheckIn: null };
    expect(getDisplayNickname(profile)).toBe(DEFAULT_NICKNAME);
    expect(getMatchPlayerName(profile, "我方")).toBe("我方");

    expect(normalizeNickname("  江南\t  雀神\u0007  ")).toBe("江南 雀神");

    const updated = setNickname(profile, "  江南雀神  ");
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      profile = updated.profile;
      expect(updated.nickname).toBe("江南雀神");
      expect(getDisplayNickname(profile)).toBe("江南雀神");
      expect(getMatchPlayerName(profile, "我方")).toBe("江南雀神");
      expect(getMatchPlayerName(profile, "房主")).toBe("江南雀神");
    }

    const tooLong = setNickname(profile, "一二三四五六七八九十甲乙丙");
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.code).toBe("TOO_LONG");
      expect(tooLong.message).toContain(String(NICKNAME_MAX_LENGTH));
    }

    const reset = setNickname(profile, "   ");
    expect(reset.ok).toBe(true);
    if (reset.ok) {
      profile = reset.profile;
      expect(reset.nickname).toBeNull();
      expect(profile.nickname).toBeUndefined();
      expect(getDisplayNickname(profile)).toBe(DEFAULT_NICKNAME);
      expect(getMatchPlayerName(profile, "我方")).toBe("我方");
    }
  });

  it("passes custom playerName into LocalSessionAdapter seat 0", async () => {
    const local = new LocalSessionAdapter();
    let seenName = "";
    local.subscribe({
      onEvents: () => {},
      onSnapshot(view) {
        seenName = view.seats[0].name;
      },
    });
    await local.connect({ playerName: "赌王阿强", roundLimit: 5 });
    await local.disconnect();
    expect(seenName).toBe("赌王阿强");
  });
});
