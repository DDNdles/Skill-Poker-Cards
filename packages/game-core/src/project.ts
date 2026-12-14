import { STANDARD_DECK, sortCardsDesc } from "./cards.js";
import type {
  CharacterSkillState,
  GameEvent,
  GameState,
  PlayerViewState,
  PublicPendingResolveView,
  PublicSeatView,
  SeatIndex,
} from "./types.js";

function cloneSkillState(skill: CharacterSkillState): CharacterSkillState {
  if (skill.kind === "lahire") {
    return { ...skill };
  }
  if (skill.kind === "caesar") {
    return { ...skill };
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
    skillState: cloneSkillState(seat.skillState),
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
 * All GameEvents emitted by the engine are already public-safe (no hidden hands).
 * Kept as a dedicated projection hook so future private-hand skills can sanitize cleanly per seat.
 */
export function sanitizeEventsForSeat(events: readonly GameEvent[], _viewerSeat: SeatIndex): GameEvent[] {
  return events.slice();
}

const VALID_STANDARD_IDS = new Set<string>(STANDARD_DECK.map((c) => c.id));

/**
 * Verifies the 54-card conservation invariant across all piles:
 * hand[0] + hand[1] + hand[2] + bottom + table + discard === 54 unique standard cards.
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
    if (total === 0 || total === 54) return { ok: true };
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

  if (all.length !== 54) {
    return {
      ok: false,
      reason: `Card count conservation violated: expected 54, got ${all.length} (hands=${state.seats[0].hand.length}+${state.seats[1].hand.length}+${state.seats[2].hand.length}, bottom=${state.bottomCards.length}, table=${state.tableCards.length}, discard=${state.discardPile.length})`,
    };
  }

  const seen = new Set<string>();
  for (const card of all) {
    if (!VALID_STANDARD_IDS.has(card.id)) {
      return { ok: false, reason: `Unknown card id: ${card.id}` };
    }
    if (seen.has(card.id)) {
      return { ok: false, reason: `Duplicate card id detected: ${card.id}` };
    }
    seen.add(card.id);
  }

  return { ok: true };
}
