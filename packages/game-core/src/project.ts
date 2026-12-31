import {
  STANDARD_DECK,
  STANDARD_UNO_DECK,
  createBluffDisguiseCards,
  isGeneratedCardId,
  isUnoCardId,
  sortCardsDesc,
} from "./cards.js";
import {
  isUnoRuleMode,
  normalizeGameRuleMode,
  type Card,
  type CharacterSkillState,
  type GameEvent,
  type GameState,
  type PlayerViewState,
  type PublicPendingResolveView,
  type PublicSeatStatusEffectsView,
  type PublicSeatView,
  type SeatIndex,
  type SeatState,
} from "./types.js";

function computeViewerMultiplier(state: GameState, _viewerSeat: SeatIndex): number {
  const mult = state.multiplier;
  if (state.config.maxMultiplier !== null && mult > state.config.maxMultiplier) {
    return state.config.maxMultiplier;
  }
  return mult;
}

function cloneSkillState(skill: CharacterSkillState, isOwner: boolean): CharacterSkillState {
  switch (skill.kind) {
    case "argine":
      return {
        ...skill,
        mission: skill.mission ? { ...skill.mission } : null,
      };
    case "pallas":
      return {
        ...skill,
        // Strict anti-cheat: never expose Pallas's marked trap card IDs to any other seat
        trappedCardIds: isOwner ? skill.trappedCardIds.slice() : [],
      };
    case "rachel":
      return {
        ...skill,
        // Strict anti-cheat: never expose Rachel's unplayed preview pool or mandatory card IDs to others
        draftPool: isOwner ? skill.draftPool.slice() : [],
        mandatoryCardIds: isOwner ? skill.mandatoryCardIds.slice() : [],
      };
    case "charles":
      return {
        ...skill,
        offeredDecrees: isOwner ? skill.offeredDecrees.slice() : [],
      };
    default:
      return { ...skill };
  }
}

function cloneStatusEffectsView(seat: SeatState, isOwner: boolean): PublicSeatStatusEffectsView {
  const fx = seat.statusEffects;
  const handIdSet = new Set(seat.hand.map((c) => c.id));
  return {
    fogOfWar: fx.fogOfWar
      ? {
          turnsLeft: fx.fogOfWar.turnsLeft,
          hintLocked: fx.fogOfWar.hintLocked,
          revealedCardIds: isOwner
            ? fx.fogOfWar.revealedCardIds.filter((id) => handIdSet.has(id))
            : [],
        }
      : null,
    dayunTruck: fx.dayunTruck
      ? {
          turnsLeft: fx.dayunTruck.turnsLeft,
          dyingCount: fx.dayunTruck.dyingCardIds.filter((id) => handIdSet.has(id)).length,
          dyingCardIds: isOwner
            ? fx.dayunTruck.dyingCardIds.filter((id) => handIdSet.has(id))
            : [],
        }
      : null,
    zhangXuefeng: fx.zhangXuefeng
      ? {
          turnsLeft: fx.zhangXuefeng.turnsLeft,
          turnDurationMs: fx.zhangXuefeng.turnDurationMs,
        }
      : null,
    troublemaker: fx.troublemaker
      ? {
          turnsLeft: fx.troublemaker.turnsLeft,
        }
      : null,
  };
}

function projectViewerHandOrder(seat: SeatState): Card[] {
  const tm = seat.statusEffects.troublemaker;
  if (!tm || tm.turnsLeft <= 0) {
    return sortCardsDesc(seat.hand);
  }
  const byId = new Map(seat.hand.map((c) => [c.id, c]));
  const ordered: Card[] = [];
  const placed = new Set<string>();
  for (const id of tm.shuffledOrder) {
    const card = byId.get(id);
    if (card && !placed.has(id)) {
      ordered.push(card);
      placed.add(id);
    }
  }
  for (const card of sortCardsDesc(seat.hand)) {
    if (!placed.has(card.id)) {
      ordered.push(card);
      placed.add(card.id);
    }
  }
  return ordered;
}

/**
 * Anti-cheat perspective projector.
 * Strictly strips all opponent hand card IDs, hidden traps, unrevealed bluff cards,
 * Rachel's preview pool, Charles's unchosen decrees, and opponent reactionMode settings.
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
    statusEffects: cloneStatusEffectsView(seat, seat.seat === viewerSeat),
  })) as [PublicSeatView, PublicSeatView, PublicSeatView];

  let pendingResolve: PublicPendingResolveView | null = null;
  if (state.pendingResolve) {
    const pr = state.pendingResolve;
    if (pr.kind === "caesar_cut") {
      pendingResolve = {
        kind: "caesar_cut",
        responderSeat: pr.responderSeat,
        sourceSeat: pr.sourceSeat,
        windowIndexInTurn: pr.windowIndexInTurn,
        maxRemovable: pr.maxRemovable,
        openedAt: pr.openedAt,
        durationMs: pr.durationMs,
        canAct: pr.responderSeat === viewerSeat,
      };
    } else if (pr.kind === "bluff_challenge") {
      pendingResolve = {
        kind: "bluff_challenge",
        responderSeat: pr.responderSeat,
        sourceSeat: pr.sourceSeat,
        windowIndexInTurn: pr.windowIndexInTurn,
        openedAt: pr.openedAt,
        durationMs: pr.durationMs,
        canAct: pr.responderSeat === viewerSeat,
        claimedCombo: { ...pr.claimedCombo },
        cardCount: pr.cardCount,
      };
    } else if (pr.kind === "judith_thorn") {
      pendingResolve = {
        kind: "judith_thorn",
        responderSeat: pr.responderSeat,
        sourceSeat: pr.sourceSeat,
        windowIndexInTurn: pr.windowIndexInTurn,
        openedAt: pr.openedAt,
        durationMs: pr.durationMs,
        canAct: pr.responderSeat === viewerSeat,
        beaterMinCard: pr.beaterMinCard,
        judithPrevCard: pr.judithPrevCard,
      };
    } else {
      pendingResolve = {
        kind: "uno_skip_counter",
        responderSeat: pr.responderSeat,
        sourceSeat: pr.sourceSeat,
        windowIndexInTurn: pr.windowIndexInTurn,
        openedAt: pr.openedAt,
        durationMs: pr.durationMs,
        canAct: pr.responderSeat === viewerSeat,
        skipCard: pr.skipCard,
      };
    }
  }

  const showBottom =
    state.phase === "landlord_reveal" ||
    state.phase === "doubling" ||
    state.phase === "decree_setup" ||
    state.phase === "trap_setup" ||
    state.phase === "turn_play" ||
    state.phase === "pending_resolve" ||
    state.phase === "turn_advance" ||
    state.phase === "round_end";

  // Display synthesized face-up disguised cards on the table while an unrevealed Black Joker bluff stands
  const unrevealedBluff = state.tableBluff !== null && !state.tableBluff.revealed ? state.tableBluff : null;
  const hideBluffRealFromViewer =
    unrevealedBluff !== null && unrevealedBluff.ownerSeat !== viewerSeat;

  const projectedTableCards = unrevealedBluff
    ? unrevealedBluff.disguisedCards.slice()
    : state.tableCards.slice();

  const projectedBids: [number | null, number | null, number | null] =
    state.phase === "bidding"
      ? ([0, 1, 2].map((s) => {
          const val = state.bids[s as SeatIndex];
          if (val === null) return null;
          return s === viewerSeat ? val : -1;
        }) as [number | null, number | null, number | null])
      : [state.bids[0], state.bids[1], state.bids[2]];

  return {
    viewerSeat,
    ruleMode: normalizeGameRuleMode(state.config.ruleMode),
    phase: state.phase,
    roundNumber: state.roundNumber,
    roundLimit: state.config.roundLimit,
    redealCount: state.redealCount,
    currentSeat: state.currentSeat,
    turnDirection: state.turnDirection,
    landlordSeat: state.landlordSeat,
    myDraftOptions: state.phase === "hero_draft" ? state.draftOptions[viewerSeat].slice() : [],
    draftPicked: [
      state.draftPicks[0] !== null,
      state.draftPicks[1] !== null,
      state.draftPicks[2] !== null,
    ],
    myDraftPick: state.phase === "hero_draft" ? state.draftPicks[viewerSeat] : null,
    introConfirmed: [state.introConfirmed[0], state.introConfirmed[1], state.introConfirmed[2]],
    highestBid: state.highestBid,
    highestBidder: state.highestBidder,
    bids: projectedBids,
    bidEligibleSeats: state.bidEligibleSeats.slice(),
    bidTieRound: state.bidTieRound,
    bidTieFloor: state.bidTieFloor,
    doubleChoices: [state.doubleChoices[0], state.doubleChoices[1], state.doubleChoices[2]],
    myHand: projectViewerHandOrder(viewer),
    myItemInventory: { ...viewer.itemInventory },
    myHintLocked: Boolean(
      viewer.statusEffects.fogOfWar?.hintLocked ||
        viewer.statusEffects.zhangXuefeng !== null ||
        viewer.statusEffects.troublemaker !== null,
    ),
    myTurnDurationMs: viewer.statusEffects.zhangXuefeng
      ? viewer.statusEffects.zhangXuefeng.turnDurationMs
      : null,
    myReactionMode: viewer.reactionMode,
    myMatchResponseMuted: viewer.matchResponseMuted,
    myLastLeadKind: viewer.lastLeadKind,
    seats: publicSeats,
    bottomCount: state.bottomCards.length,
    revealedBottomCards: showBottom ? state.revealedBottomCards.slice() : [],
    tableCards: projectedTableCards,
    tableCombo: state.tableCombo ? { ...state.tableCombo } : null,
    unoState: state.unoState
      ? {
          ...state.unoState,
          drawPileCount: state.unoDrawPile.length,
          discardPileCount: state.unoDiscardPile.length,
          anchorColors: state.unoState.anchorColors.slice(),
        }
      : null,
    tableBluff: state.tableBluff
      ? {
          ownerSeat: state.tableBluff.ownerSeat,
          count: state.tableBluff.disguisedCards.length,
          claimedCombo: { ...state.tableBluff.claimedCombo },
          revealed: state.tableBluff.revealed,
          ...(state.tableBluff.ownerSeat === viewerSeat
            ? { ownerRealCards: state.tableBluff.realCards.slice() }
            : {}),
        }
      : null,
    tableRuleState: {
      revolutionActive: state.tableRuleState.revolutionActive,
      lockedColorPattern: state.tableRuleState.lockedColorPattern,
      lockedOutSeats: state.tableRuleState.lockedOutSeats.slice(),
    },
    activeDecrees: state.activeDecrees.slice(),
    lastPlaySeat: state.lastPlaySeat,
    passCount: state.passCount,
    discardCards: state.discardPile.slice(),
    doubleReceive: state.doubleReceive
      ? {
          ...state.doubleReceive,
          baseCombo: { ...state.doubleReceive.baseCombo },
          firstPlayCards:
            state.doubleReceive.firstPlayCards === null
              ? null
              : hideBluffRealFromViewer && unrevealedBluff
                ? unrevealedBluff.disguisedCards.slice()
                : state.doubleReceive.firstPlayCards.slice(),
          firstPlayCombo: state.doubleReceive.firstPlayCombo
            ? { ...state.doubleReceive.firstPlayCombo }
            : null,
        }
      : null,
    pendingResolve,
    bombCount: state.bombCount,
    rocketCount: state.rocketCount,
    longComboSurgeCount: state.longComboSurgeCount,
    multiplier: computeViewerMultiplier(state, viewerSeat),
    baseScore: state.config.baseScore,
    maxMultiplier: state.config.maxMultiplier,
    settlement: state.settlement
      ? {
          ...state.settlement,
          doubleFactors: [...state.settlement.doubleFactors] as [1 | 2 | 4, 1 | 2 | 4, 1 | 2 | 4],
          remainingCards: [...state.settlement.remainingCards] as [number, number, number],
          seatMultipliers: [...state.settlement.seatMultipliers] as [number, number, number],
          deltas: [...state.settlement.deltas] as [number, number, number],
          newScores: [...state.settlement.newScores] as [number, number, number],
        }
      : null,
  };
}

/**
 * Sanitizes per-seat private information in GameEvents.
 */
export function sanitizeEventsForSeat(events: readonly GameEvent[], viewerSeat: SeatIndex): GameEvent[] {
  return events.map((ev) => {
    if (ev.type === "HERO_DRAFT_STARTED") {
      return { ...ev, optionsBySeat: null };
    }
    if (ev.type === "HERO_DRAFT_PICKED" && ev.seat !== viewerSeat) {
      return { ...ev, characterId: null };
    }
    if (ev.type === "ARGINE_LETTER_ADDED" && ev.seat !== viewerSeat) {
      return { ...ev, card: null };
    }
    if (ev.type === "RACHEL_DRAWN" && ev.seat !== viewerSeat) {
      return { ...ev, cards: null };
    }
    if (ev.type === "RACHEL_PICKED" && ev.seat !== viewerSeat) {
      return { ...ev, cards: null };
    }
    if (ev.type === "CARDS_PLAYED" && ev.faceDown) {
      return {
        ...ev,
        cards: createBluffDisguiseCards(ev.combo),
      };
    }
    if (ev.type === "BID_PLACED" && ev.sealed && ev.seat !== viewerSeat) {
      return { ...ev, bid: 0 };
    }
    if (ev.type === "TACTICAL_ITEM_USED" && ev.targetSeat !== viewerSeat) {
      return { ...ev, affectedCardIds: null };
    }
    if (ev.type === "FOG_NEIGHBORS_REVEALED" && ev.seat !== viewerSeat) {
      return { ...ev, revealedCardIds: null };
    }
    if (ev.type === "UNO_CARDS_DRAWN" && ev.seat !== viewerSeat) {
      return { ...ev, cards: null };
    }
    return ev;
  });
}

const VALID_STANDARD_IDS = new Set<string>(STANDARD_DECK.map((c) => c.id));
const VALID_UNO_IDS = new Set<string>(STANDARD_UNO_DECK.map((c) => c.id));

/**
 * Verifies strict card conservation across all piles:
 * - Standard mode: 54 unique standard cards + generatedCardsCount unique generated cards.
 * - UNO modes: 54 unique standard cards + 100 unique UNO cards + generatedCardsCount unique generated cards.
 */
export function verifyDeckConservation(state: GameState): { ok: true } | { ok: false; reason: string } {
  const unoActive = isUnoRuleMode(state.config.ruleMode);
  const expectedUno = unoActive ? VALID_UNO_IDS.size : 0;

  if (state.phase === "character_select" || state.phase === "hero_draft") {
    const total =
      state.seats[0].hand.length +
      state.seats[1].hand.length +
      state.seats[2].hand.length +
      state.bottomCards.length +
      state.tableCards.length +
      state.discardPile.length +
      state.unoDrawPile.length +
      state.unoDiscardPile.length;
    if (total === 0 || total === 54 + expectedUno + state.generatedCardsCount) return { ok: true };
    return { ok: false, reason: `Unexpected card count in ${state.phase}: ${total}` };
  }

  const all = [
    ...state.seats[0].hand,
    ...state.seats[1].hand,
    ...state.seats[2].hand,
    ...state.bottomCards,
    ...state.tableCards,
    ...state.discardPile,
    ...state.unoDrawPile,
    ...state.unoDiscardPile,
  ];

  const expectedTotal = 54 + expectedUno + state.generatedCardsCount;
  if (all.length !== expectedTotal) {
    return {
      ok: false,
      reason: `Card count conservation violated: expected ${expectedTotal}, got ${all.length} (hands=${state.seats[0].hand.length}+${state.seats[1].hand.length}+${state.seats[2].hand.length}, bottom=${state.bottomCards.length}, table=${state.tableCards.length}, discard=${state.discardPile.length}, unoDraw=${state.unoDrawPile.length}, unoDiscard=${state.unoDiscardPile.length}, generated=${state.generatedCardsCount})`,
    };
  }

  const seen = new Set<string>();
  let standardCount = 0;
  let unoCount = 0;
  let generatedCount = 0;
  for (const card of all) {
    const isStandard = VALID_STANDARD_IDS.has(card.id);
    const isUno = isUnoCardId(card.id);
    const isGenerated = isGeneratedCardId(card.id);
    if (!isStandard && !isUno && !isGenerated) {
      return { ok: false, reason: `Unknown card id: ${card.id}` };
    }
    if (seen.has(card.id)) {
      return { ok: false, reason: `Duplicate card id detected: ${card.id}` };
    }
    seen.add(card.id);
    if (isStandard) standardCount += 1;
    else if (isUno) unoCount += 1;
    else generatedCount += 1;
  }

  if (standardCount !== 54 || unoCount !== expectedUno || generatedCount !== state.generatedCardsCount) {
    return {
      ok: false,
      reason: `Card partition mismatch: standard=${standardCount}/54, uno=${unoCount}/${expectedUno}, generated=${generatedCount}/${state.generatedCardsCount}`,
    };
  }

  return { ok: true };
}
