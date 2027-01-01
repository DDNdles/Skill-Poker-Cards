import { z } from "zod";
import { isBluffMaskCardId, isValidCardId } from "./cards.js";
import type { CharacterId, PlayableCharacterId, ReactionMode, SeatIndex } from "./types.js";

export const SeatIndexSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);

export const CharacterIdSchema = z.enum([
  "lahire",
  "caesar",
  "s_k_david",
  "h_k_charles",
  "c_k_alexandre",
  "s_q_pallas",
  "h_q_judith",
  "d_q_rachel",
  "c_q_argine",
  "s_j_ogier",
  "d_j_hector",
  "c_j_lancelot",
  "joker_red",
  "joker_black",
]);

export const PlayableCharacterIdSchema = CharacterIdSchema;

export const ReactionModeSchema = z.enum(["AUTO", "ON", "OFF"]);

export const GameRuleModeSchema = z.enum(["skill", "uno", "skill_uno"]);

export const BidValueSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
]);

export const DoubleFactorSchema = z.union([z.literal(1), z.literal(2), z.literal(4)]);

export const CharlesDecreeIdSchema = z.enum([
  "short_straight",
  "two_pair_chain",
  "king_decree_skip",
  "heavy_combo_double",
]);

export const ComboKindSchema = z.enum([
  "single",
  "pair",
  "triple",
  "triple_one",
  "triple_pair",
  "straight",
  "double_straight",
  "airplane",
  "airplane_single",
  "airplane_pair",
  "four_two_singles",
  "four_two_pairs",
  "bomb",
  "rocket",
]);

export const CardIdSchema = z.string().refine((value) => isValidCardId(value), {
  message: "Invalid card ID",
});

export const CaesarCutCardIdSchema = z
  .string()
  .refine((value) => isValidCardId(value) || isBluffMaskCardId(value), {
    message: "Invalid card ID",
  });

export const BluffClaimSchema = z.object({
  kind: ComboKindSchema,
  mainRank: z.number().int().min(3).max(17),
  length: z.number().int().min(1).max(5),
  chainLength: z.number().int().min(1).max(5),
});

export const NormalCardRankSchema = z.enum([
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
  "A",
  "2",
]);

export const JokerRedWildSchema = z.object({
  cardId: CardIdSchema,
  asRank: NormalCardRankSchema,
});

export const ConcreteUnoColorSchema = z.enum(["red", "yellow", "blue", "green"]);

export const PlayCardsOptionsSchema = z
  .object({
    ogierRevolution: z.boolean().optional(),
    lancelotLockSuit: z.boolean().optional(),
    hectorBurnCardIds: z.array(CardIdSchema).min(1).max(2).optional(),
    bluffClaim: BluffClaimSchema.optional(),
    jokerRedWild: JokerRedWildSchema.optional(),
    unoChosenColor: ConcreteUnoColorSchema.optional(),
  })
  .optional();

export const JudithThornChoiceSchema = z.enum(["take_min", "give_prev", "skip"]);

export const TablePropKindSchema = z.enum(["egg", "cappuccino"]);

export const TacticalItemIdSchema = z.enum([
  "fog_of_war",
  "dayun_truck",
  "zhang_xuefeng",
  "troublemaker",
]);

export const TacticalItemInventorySchema = z
  .object({
    fog_of_war: z.number().int().min(0).max(99).optional(),
    dayun_truck: z.number().int().min(0).max(99).optional(),
    zhang_xuefeng: z.number().int().min(0).max(99).optional(),
    troublemaker: z.number().int().min(0).max(99).optional(),
    egg: z.number().int().min(0).max(99).optional(),
    cappuccino: z.number().int().min(0).max(99).optional(),
  })
  .optional();

export const GameCommandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("select_character"),
    seat: SeatIndexSchema,
    characterId: CharacterIdSchema,
  }),
  z.object({
    type: z.literal("start_round"),
    seed: z.number().int().optional(),
    startingBidder: SeatIndexSchema.optional(),
    skipDraft: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("pick_draft_hero"),
    seat: SeatIndexSchema,
    characterId: CharacterIdSchema,
    timedOut: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("confirm_intro"),
    seat: SeatIndexSchema,
  }),
  z.object({
    type: z.literal("place_bid"),
    seat: SeatIndexSchema,
    bid: BidValueSchema,
  }),
  z.object({
    type: z.literal("confirm_landlord"),
    seat: SeatIndexSchema.optional(),
  }),
  z.object({
    type: z.literal("choose_double"),
    seat: SeatIndexSchema,
    factor: DoubleFactorSchema,
  }),
  z.object({
    type: z.literal("choose_decree"),
    seat: SeatIndexSchema,
    decreeId: CharlesDecreeIdSchema,
  }),
  z.object({
    type: z.literal("switch_decree"),
    seat: SeatIndexSchema,
    decreeId: CharlesDecreeIdSchema,
  }),
  z.object({
    type: z.literal("ogier_revolution"),
    seat: SeatIndexSchema,
  }),
  z.object({
    type: z.literal("confirm_traps"),
    seat: SeatIndexSchema,
    cardIds: z.array(CardIdSchema).max(2),
  }),
  z.object({
    type: z.literal("rachel_draw"),
    seat: SeatIndexSchema,
  }),
  z.object({
    type: z.literal("rachel_pick"),
    seat: SeatIndexSchema,
    cardIds: z.array(CardIdSchema).max(3),
  }),
  z.object({
    type: z.literal("play_cards"),
    seat: SeatIndexSchema,
    cardIds: z.array(CardIdSchema).min(1).max(40),
    options: PlayCardsOptionsSchema,
  }),
  z.object({
    type: z.literal("pass"),
    seat: SeatIndexSchema,
  }),
  z.object({
    type: z.literal("surrender"),
    seat: SeatIndexSchema,
  }),
  z.object({
    type: z.literal("caesar_cut"),
    seat: SeatIndexSchema,
    removeCardIds: z.array(CaesarCutCardIdSchema).min(1).max(3),
  }),
  z.object({
    type: z.literal("uno_skip_bomb"),
    seat: SeatIndexSchema,
    cardIds: z.array(CardIdSchema).min(2).max(4),
  }),
  z.object({
    type: z.literal("challenge_bluff"),
    seat: SeatIndexSchema,
    challenge: z.boolean(),
    timedOut: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("judith_thorn"),
    seat: SeatIndexSchema,
    choice: JudithThornChoiceSchema,
    cardId: CardIdSchema.optional(),
    timedOut: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("reaction_pass"),
    seat: SeatIndexSchema,
    hesitated: z.boolean().optional(),
    timedOut: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("set_reaction_mode"),
    seat: SeatIndexSchema,
    mode: ReactionModeSchema,
  }),
  z.object({
    type: z.literal("throw_prop"),
    seat: SeatIndexSchema,
    targetSeat: SeatIndexSchema,
    prop: TablePropKindSchema,
  }),
  z.object({
    type: z.literal("use_tactical_item"),
    seat: SeatIndexSchema,
    targetSeat: SeatIndexSchema,
    item: TacticalItemIdSchema,
    buyIfEmpty: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("turn_timeout"),
    seat: SeatIndexSchema,
  }),
  z.object({
    type: z.literal("rematch"),
    seed: z.number().int().optional(),
    skipDraft: z.boolean().optional(),
  }),
]);

/**
 * Network client-to-server message schemas.
 * The server binds `seat` authoritatively from client session identity rather than trusting client input.
 */
export const ClientMessageSchemas = {
  select_character: z.object({
    characterId: PlayableCharacterIdSchema,
  }),
  set_ready: z.object({
    ready: z.boolean(),
  }),
  fill_ai_and_start: z.object({}).optional().default({}),
  pick_draft_hero: z.object({
    characterId: PlayableCharacterIdSchema,
  }),
  confirm_intro: z.object({}).optional().default({}),
  place_bid: z.object({
    bid: BidValueSchema,
  }),
  confirm_landlord: z.object({}).optional().default({}),
  choose_double: z.object({
    factor: DoubleFactorSchema,
  }),
  choose_decree: z.object({
    decreeId: CharlesDecreeIdSchema,
  }),
  switch_decree: z.object({
    decreeId: CharlesDecreeIdSchema,
  }),
  ogier_revolution: z.object({}).optional().default({}),
  confirm_traps: z.object({
    cardIds: z.array(CardIdSchema).max(2),
  }),
  rachel_draw: z.object({}).optional().default({}),
  rachel_pick: z.object({
    cardIds: z.array(CardIdSchema).max(3),
  }),
  play_cards: z.object({
    cardIds: z.array(CardIdSchema).min(1).max(40),
    options: PlayCardsOptionsSchema,
  }),
  pass: z.object({}).optional().default({}),
  surrender: z.object({}).optional().default({}),
  caesar_cut: z.object({
    removeCardIds: z.array(CaesarCutCardIdSchema).min(1).max(3),
  }),
  uno_skip_bomb: z.object({
    cardIds: z.array(CardIdSchema).min(2).max(4),
  }),
  challenge_bluff: z.object({
    challenge: z.boolean(),
  }),
  judith_thorn: z.object({
    choice: JudithThornChoiceSchema,
    cardId: CardIdSchema.optional(),
  }),
  reaction_pass: z.object({}).optional().default({}),
  set_reaction_mode: z.object({
    mode: ReactionModeSchema,
  }),
  throw_prop: z.object({
    targetSeat: SeatIndexSchema,
    prop: TablePropKindSchema,
  }),
  use_tactical_item: z.object({
    targetSeat: SeatIndexSchema,
    item: TacticalItemIdSchema,
    buyIfEmpty: z.boolean().optional(),
  }),
  rematch: z.object({}).optional().default({}),
} as const;

export type ClientMessageType = keyof typeof ClientMessageSchemas;

export type ClientMessagePayload<T extends ClientMessageType> = z.infer<(typeof ClientMessageSchemas)[T]>;

export const ClientActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("select_character"), characterId: PlayableCharacterIdSchema }),
  z.object({ type: z.literal("set_ready"), ready: z.boolean() }),
  z.object({ type: z.literal("fill_ai_and_start") }),
  z.object({ type: z.literal("pick_draft_hero"), characterId: PlayableCharacterIdSchema }),
  z.object({ type: z.literal("confirm_intro") }),
  z.object({ type: z.literal("place_bid"), bid: BidValueSchema }),
  z.object({ type: z.literal("confirm_landlord") }),
  z.object({ type: z.literal("choose_double"), factor: DoubleFactorSchema }),
  z.object({ type: z.literal("choose_decree"), decreeId: CharlesDecreeIdSchema }),
  z.object({ type: z.literal("switch_decree"), decreeId: CharlesDecreeIdSchema }),
  z.object({ type: z.literal("ogier_revolution") }),
  z.object({ type: z.literal("confirm_traps"), cardIds: z.array(CardIdSchema).max(2) }),
  z.object({ type: z.literal("rachel_draw") }),
  z.object({ type: z.literal("rachel_pick"), cardIds: z.array(CardIdSchema).max(3) }),
  z.object({
    type: z.literal("play_cards"),
    cardIds: z.array(CardIdSchema).min(1).max(40),
    options: PlayCardsOptionsSchema,
  }),
  z.object({ type: z.literal("pass") }),
  z.object({ type: z.literal("surrender") }),
  z.object({ type: z.literal("caesar_cut"), removeCardIds: z.array(CaesarCutCardIdSchema).min(1).max(3) }),
  z.object({ type: z.literal("uno_skip_bomb"), cardIds: z.array(CardIdSchema).min(2).max(4) }),
  z.object({ type: z.literal("challenge_bluff"), challenge: z.boolean() }),
  z.object({ type: z.literal("judith_thorn"), choice: JudithThornChoiceSchema, cardId: CardIdSchema.optional() }),
  z.object({ type: z.literal("reaction_pass") }),
  z.object({ type: z.literal("set_reaction_mode"), mode: ReactionModeSchema }),
  z.object({ type: z.literal("throw_prop"), targetSeat: SeatIndexSchema, prop: TablePropKindSchema }),
  z.object({
    type: z.literal("use_tactical_item"),
    targetSeat: SeatIndexSchema,
    item: TacticalItemIdSchema,
    buyIfEmpty: z.boolean().optional(),
  }),
  z.object({ type: z.literal("rematch") }),
]);

export type ClientAction = z.infer<typeof ClientActionSchema>;

export const RoomCodeSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{6}$/, "房间号必须为 6 位数字");

export type ParsedSeatIndex = SeatIndex;
export type ParsedCharacterId = CharacterId;
export type ParsedPlayableCharacterId = PlayableCharacterId;
export type ParsedReactionMode = ReactionMode;
