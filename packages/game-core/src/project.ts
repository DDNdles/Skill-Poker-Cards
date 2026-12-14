import { STANDARD_DECK, isGeneratedCardId, sortCardsDesc } from "./cards.js";
import type {
  CharacterSkillState,
  GameEvent,
  GameState,
  PlayerViewState,
  PublicPendingResolveView,
  PublicSeatView,
  SeatIndex,
} from "./types.js";

function cloneSkillState(skill: CharacterSkillState, isOwner: boolean): CharacterSkillState {
  if (skill.kind === "lahire") {
    return { ...skill };
  }
  if (skill.kind === "caesar") {
    return { ...skill };
  }
  if (skill.kind === "argine") {
    return {
      ...skill,
      mission: skill.mission ? { ...skill.mission } : null,
    };
  }
  if (skill.kind === "pallas") {
    return {
      ...skill,
      // Strict anti-cheat: never expose Pallas's marked trap card IDs to any other seat
      trappedCardIds: isOwner ? skill.trappedCardIds.slice() : [],
    };
  }
  return { kind: "none" };
}

/**
 * Anti-cheat perspective projector.
 * Strictly strips all opponent hand card IDs and all opponent reactionMode settings.
 */
export function projectStateForSeat(state: GameState, viewerSeat: SeatIndex): PlayerViewState {
  const viewer = state.seats[viewerSeat];

  const publicSeats = state.seats.map((seat): PublicSeatView => ({
    seat: seat.seat,
    name: seat.name,
    characterId: seat.characterId,
    isAI: seat.isAI,
    connected: seat.connected,
    ready: seat.ready,
    handCount: seat.hand.length,
    score: seat.score,
    role:
      state.landlordSeat === null
        ? null
        : state.landlordSeat === seat.seat
          ? "landlord"
          : "farmer",
    skillState: cloneSkillState(seat.skillState, seat.seat === viewerSeat),
  })) as [PublicSeatView, PublicSeatView, PublicSeatView];

  const pendingResolve: PublicPendingResolveView | null = state.pendingResolve
    ? {
        kind: state.pendingResolve.kind,
        responderSeat: state.pendingResolve.responderSeat,
        sourceSeat: state.pendingResolve.sourceSeat,
        windowIndexInTurn: state.pendingResolve.windowIndexInTurn,
        maxRemovable: state.pendingResolve.maxRemovable,
        openedAt: state.pendingResolve.openedAt,
        durationMs: state.pendingResolve.durationMs,
        canAct: state.pendingResolve.responderSeat === viewerSeat,
      }
    : null;

  const showBottom =
    state.phase === "landlord_reveal" ||
    state.phase === "trap_setup" ||
    state.phase === "turn_play" ||
    state.phase === "pending_resolve" ||
    state.phase === "turn_advance" ||
    state.phase === "round_end";

  return {
    viewerSeat,
    phase: state.phase,
    roundNumber: state.roundNumber,
    redealCount: state.redealCount,
    currentSeat: state.currentSeat,
    landlordSeat: state.landlordSeat,
    highestBid: state.highestBid,
    highestBidder: state.highestBidder,
    bids: [state.bids[0], state.bids[1], state.bids[2]],
    myHand: sortCardsDesc(viewer.hand),
    myReactionMode: viewer.reactionMode,
    myMatchResponseMuted: viewer.matchResponseMuted,
    seats: publicSeats,
    bottomCount: state.bottomCards.length,
    revealedBottomCards: showBottom ? state.revealedBottomCards.slice() : [],
    tableCards: state.tableCards.slice(),
    tableCombo: state.tableCombo ? { ...state.tableCombo } : null,
    lastPlaySeat: state.lastPlaySeat,
    passCount: state.passCount,
    discardCards: state.discardPile.slice(),
    doubleReceive: state.doubleReceive ? { ...state.doubleReceive } : null,
    pendingResolve,
    bombCount: state.bombCount,
    rocketCount: state.rocketCount,
    multiplier: state.multiplier,
    baseScore: state.config.baseScore,
    maxMultiplier: state.config.maxMultiplier,
    settlement: state.settlement
      ? {
          ...state.settlement,
          deltas: [...state.settlement.deltas] as [number, number, number],
          newScores: [...state.settlement.newScores] as [number, number, number],
        }
      : null,
  };
}

/**
 * Sanitizes per-seat private information in GameEvents (e.g., strips generated card IDs for non-owners).
 */
export function sanitizeEventsForSeat(events: readonly GameEvent[], viewerSeat: SeatIndex): GameEvent[] {
  return events.map((ev) => {
    if (ev.type === "ARGINE_LETTER_ADDED" && ev.seat !== viewerSeat) {
      return {
        ...ev,
        card: null,
      };
    }
    return ev;
  });
}

const VALID_STANDARD_IDS = new Set<string>(STANDARD_DECK.map((c) => c.id));

/**
 * Verifies strict card conservation across all piles:
 * hand[0] + hand[1] + hand[2] + bottom + table + discard === 54 unique standard cards + generatedCardsCount unique generated cards.
 */
export function verifyDeckConservation(state: GameState): { ok: true } | { ok: false; reason: string } {
  if (state.phase === "character_select") {
    const total =
      state.seats[0].hand.length +
      state.seats[1].hand.length +
      state.seats[2].hand.length +
      state.bottomCards.length +
      state.tableCards.length +
      state.discardPile.length;
    if (total === 0 || total === 54 + state.generatedCardsCount) return { ok: true };
    return { ok: false, reason: `Unexpected card count in character_select: ${total}` };
  }

  const all = [
    ...state.seats[0].hand,
    ...state.seats[1].hand,
    ...state.seats[2].hand,
    ...state.bottomCards,
    ...state.tableCards,
    ...state.discardPile,
  ];

  const expectedTotal = 54 + state.generatedCardsCount;
  if (all.length !== expectedTotal) {
    return {
      ok: false,
      reason: `Card count conservation violated: expected ${expectedTotal}, got ${all.length} (hands=${state.seats[0].hand.length}+${state.seats[1].hand.length}+${state.seats[2].hand.length}, bottom=${state.bottomCards.length}, table=${state.tableCards.length}, discard=${state.discardPile.length}, generated=${state.generatedCardsCount})`,
    };
  }

  const seen = new Set<string>();
  let standardCount = 0;
  let generatedCount = 0;
  for (const card of all) {
    const isStandard = VALID_STANDARD_IDS.has(card.id);
    const isGenerated = isGeneratedCardId(card.id);
    if (!isStandard && !isGenerated) {
      return { ok: false, reason: `Unknown card id: ${card.id}` };
    }
    if (seen.has(card.id)) {
      return { ok: false, reason: `Duplicate card id detected: ${card.id}` };
    }
    seen.add(card.id);
    if (isStandard) standardCount += 1;
    else generatedCount += 1;
  }

  if (standardCount !== 54 || generatedCount !== state.generatedCardsCount) {
    return {
      ok: false,
      reason: `Card partition mismatch: standard=${standardCount}/54, generated=${generatedCount}/${state.generatedCardsCount}`,
    };
  }

  return { ok: true };
}
