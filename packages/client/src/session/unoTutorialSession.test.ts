import { describe, expect, it } from "vitest";
import type { PlayerViewState } from "@skill-poker/game-core";
import type { SessionRoomInfo } from "./types.js";
import { UnoGuidedTutorialSession } from "./unoTutorialSession.js";

describe("UnoGuidedTutorialSession (hands-on 6-step playable tutorial)", () => {
  it("plays all 6 curated steps cleanly through the real UNO game engine to victory", async () => {
    const session = new UnoGuidedTutorialSession({ aiDelayMs: 0 });
    let snap: PlayerViewState | null = null;
    let info: SessionRoomInfo | null = null;

    const waitUntilPlayerTurn = async () => {
      for (let i = 0; i < 40; i += 1) {
        if (info?.tutorialGuide && !info.tutorialGuide.waitingForAI) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    };

    session.subscribe({
      onEvents: () => {},
      onSnapshot: (s, r) => {
        snap = s;
        info = r;
      },
    });

    await session.connect({ playerName: "测试新手" });
    expect(snap).not.toBeNull();
    expect(snap!.phase).toBe("turn_play");
    expect(snap!.ruleMode).toBe("uno");
    expect(info!.tutorialGuide?.stepIndex).toBe(0);
    expect(info!.tutorialGuide?.expectedAction).toBe("pass");

    // Wrong action on step 1 is gently rejected without mutating state
    const bad1 = await session.dispatch({ type: "play_cards", cardIds: ["D-4"] });
    expect(bad1.ok).toBe(false);

    // Step 1: Pass to draw UNO-R-2-1 ("红2") -> Left leads 5-card straight
    const s1 = await session.dispatch({ type: "pass" });
    expect(s1.ok).toBe(true);
    await waitUntilPlayerTurn();
    expect(info!.tutorialGuide?.stepIndex).toBe(1);
    expect(snap!.myHand.some((c) => c.id === "UNO-R-2-1")).toBe(true);
    expect(snap!.tableCards).toHaveLength(5);

    // Step 2: Play 5 pure UNO color-matched cards -> engine extracts pair 6 -> Right plays pair 8
    const s2 = await session.dispatch({
      type: "play_cards",
      cardIds: ["UNO-R-2-1", "UNO-B-6-1", "UNO-G-6-1", "UNO-R-8-1", "UNO-B-9-1"],
    });
    expect(s2.ok).toBe(true);
    await waitUntilPlayerTurn();
    expect(info!.tutorialGuide?.stepIndex).toBe(2);
    expect(snap!.tableCombo?.kind).toBe("pair");
    expect(snap!.tableCombo?.mainRank).toBe(8);

    // Step 3: Play Yellow +2 -> Right stacks Blue +2 (+4) -> Left stacks Red +2 (+6)
    const s3 = await session.dispatch({ type: "play_cards", cardIds: ["UNO-Y-D2-1"] });
    expect(s3.ok).toBe(true);
    await waitUntilPlayerTurn();
    expect(info!.tutorialGuide?.stepIndex).toBe(3);
    expect(snap!.unoState?.pendingDraw).toBe(6);

    // Step 4: Drop 7777 Bomb to forward-pass +6 to Right -> Right eats 6 cards & becomes lead (plays H-4) -> Left passes
    const s4 = await session.dispatch({ type: "play_cards", cardIds: ["S-7", "H-7", "C-7", "D-7"] });
    expect(s4.ok).toBe(true);
    await waitUntilPlayerTurn();
    expect(info!.tutorialGuide?.stepIndex).toBe(4);
    expect(snap!.unoState?.pendingDraw).toBe(0);
    expect(snap!.tableCards.map((c) => c.id)).toEqual(["H-4"]);
    expect(snap!.seats[1].handCount).toBeGreaterThanOrEqual(11);

    // Step 5: Lead Red Reverse -> direction flips to -1 -> Left plays Red 3 -> Right passes
    const s5 = await session.dispatch({ type: "play_cards", cardIds: ["UNO-R-REV-1"] });
    expect(s5.ok).toBe(true);
    await waitUntilPlayerTurn();
    expect(info!.tutorialGuide?.stepIndex).toBe(5);
    expect(snap!.turnDirection).toBe(-1);
    expect(snap!.tableCards.map((c) => c.id)).toEqual(["UNO-R-3-1"]);

    // Step 6: Play final Poker Diamond 4 to beat pure UNO Red 3 via DDZ track -> Tutorial Complete!
    const s6 = await session.dispatch({ type: "play_cards", cardIds: ["D-4"] });
    expect(s6.ok).toBe(true);
    expect(snap!.phase).toBe("round_end");
    expect(snap!.myHand).toHaveLength(0);
    expect(info!.tutorialGuide?.completed).toBe(true);

    await session.disconnect();
  });
});
