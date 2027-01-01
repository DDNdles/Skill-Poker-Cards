import type { CharacterId } from "../types.js";

export const UNO_FEATURE_NAMES = [
  "turnGain",
  "cardShed",
  "unoPureCrush",
  "colorControl",
  "colorStarvation",
  "attackDraw",
  "tempoDisrupt",
  "penaltyEscalate",
  "bombReflect",
  "bombAggression",
  "ddzComboSynergy",
  "rankConservation",
  "teamCoop",
  "endgameRush",
] as const;

export const UNO_FEATURE_COUNT = 14 as const;

export type UnoFeatureVector = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface UnoAIPolicy {
  readonly version: number;
  readonly styleId: CharacterId;
  readonly styleNameZh: string;
  readonly styleTag: string;
  readonly descriptionZh: string;
  readonly temperature: number;
  readonly passBias: number;
  readonly skipBombBias: number;
  readonly starveColorWeight: number;
  readonly bidBias: number;
  readonly doubleBias: number;
  readonly weights: UnoFeatureVector;
}

export interface UnoTrainingStyleReport {
  readonly styleId: CharacterId;
  readonly styleNameZh: string;
  readonly games: number;
  readonly wins: number;
  readonly winRate: number;
  readonly avgScoreDelta: number;
  readonly landlordGames: number;
  readonly landlordWinRate: number;
  readonly farmerGames: number;
  readonly farmerWinRate: number;
}

export interface UnoTrainingSummary {
  readonly totalMatches: number;
  readonly iterations: number;
  readonly matchesPerIteration: number;
  readonly seedBase: number;
  readonly trainedAt: string;
  readonly benchmarkVsPriorWinRate: number;
  readonly benchmarkVsPriorAvgDelta: number;
  readonly styles: readonly UnoTrainingStyleReport[];
}

/**
 * 14 sharply differentiated UNO+DDZ archetype priors (mapped 1-to-1 to the 14 Paris characters).
 * Used both as the Generation-0 starting point and as style-preserving regularization anchors
 * during 1,000-match self-play iteration so each AI gets stronger without collapsing into clones.
 *
 * Feature order:
 *  0: turnGain         1: cardShed         2: unoPureCrush     3: colorControl
 *  4: colorStarvation  5: attackDraw       6: tempoDisrupt     7: penaltyEscalate
 *  8: bombReflect      9: bombAggression  10: ddzComboSynergy 11: rankConservation
 * 12: teamCoop        13: endgameRush
 */
export const UNO_AI_PRIOR_POLICIES: Readonly<Record<CharacterId, UnoAIPolicy>> = {
  lahire: {
    version: 1,
    styleId: "lahire",
    styleNameZh: "红心狂攻手",
    styleTag: "BLITZ",
    descriptionZh: "高频甩牌抢攻，热衷 +2/+4 连压，极少过牌摸牌。",
    temperature: 0.66,
    passBias: -0.62,
    skipBombBias: 0.45,
    starveColorWeight: 0.32,
    bidBias: 0.0,
    doubleBias: 0.0,
    weights: [2.05, 1.85, 1.45, 1.15, 0.55, 2.05, 1.35, 1.85, 1.8, 0.95, 1.6, 1.45, 1.5, 2.2],
  },
  caesar: {
    version: 1,
    styleId: "caesar",
    styleNameZh: "凯撒控色师",
    styleTag: "COLOR_LOCK",
    descriptionZh: "专注锁定己方优势花色并卡死下家缺色，用控色节奏压垮对手。",
    temperature: 0.72,
    passBias: -0.65,
    skipBombBias: 0.25,
    starveColorWeight: 0.72,
    bidBias: 0.55,
    doubleBias: 0.45,
    weights: [1.65, 1.25, 1.65, 2.25, 1.95, 1.45, 1.35, 1.25, 1.45, 0.75, 1.35, 1.15, 1.05, 1.45],
  },
  c_q_argine: {
    version: 1,
    styleId: "c_q_argine",
    styleNameZh: "阿金娜连锁专家",
    styleTag: "PURE_CHAIN",
    descriptionZh: "擅长用低点纯 UNO 牌一对一同色压大牌，高效清理散牌连环出击。",
    temperature: 0.66,
    passBias: -0.5,
    skipBombBias: 0.25,
    starveColorWeight: 0.45,
    bidBias: -0.05,
    doubleBias: 0.05,
    weights: [2.05, 1.55, 2.15, 1.85, 1.05, 1.45, 1.25, 1.4, 1.55, 0.65, 1.55, 1.55, 1.55, 1.85],
  },
  s_q_pallas: {
    version: 1,
    styleId: "s_q_pallas",
    styleNameZh: "帕拉斯反制陷阱师",
    styleTag: "COUNTER_TRAP",
    descriptionZh: "前期沉稳蓄炸弹与黑 +4，专等对手 +牌链与跳过牌时反手炸弹反噬。",
    temperature: 0.65,
    passBias: 0.15,
    skipBombBias: 1.25,
    starveColorWeight: 0.58,
    bidBias: -0.15,
    doubleBias: 0.35,
    weights: [1.55, 1.05, 1.25, 1.25, 1.35, 1.15, 1.25, 1.45, 2.35, 0.45, 1.35, 1.95, 1.35, 1.65],
  },
  s_k_david: {
    version: 1,
    styleId: "s_k_david",
    styleNameZh: "大卫顺子节奏王",
    styleTag: "DDZ_COMBO",
    descriptionZh: "以顺子、连对、飞机等斗地主大牌型为主轴，UNO 牌仅作关键过桥。",
    temperature: 0.68,
    passBias: -0.45,
    skipBombBias: 0.25,
    starveColorWeight: 0.35,
    bidBias: 0.15,
    doubleBias: 0.1,
    weights: [2.05, 1.65, 1.05, 1.05, 0.6, 1.25, 1.05, 1.15, 1.55, 0.75, 2.35, 1.55, 1.35, 1.65],
  },
  h_k_charles: {
    version: 1,
    styleId: "h_k_charles",
    styleNameZh: "查理秩序掌控者",
    styleTag: "TEMPO_ORDER",
    descriptionZh: "精于反转与跳过调度出牌方向，牢牢掌握牌桌轮次与节奏秩序。",
    temperature: 0.68,
    passBias: -0.45,
    skipBombBias: 0.45,
    starveColorWeight: 0.55,
    bidBias: 0.3,
    doubleBias: 0.25,
    weights: [1.65, 1.2, 1.35, 1.55, 1.25, 1.35, 2.25, 1.25, 1.55, 0.75, 1.45, 1.55, 1.45, 1.45],
  },
  c_k_alexandre: {
    version: 1,
    styleId: "c_k_alexandre",
    styleNameZh: "亚历山大轰炸机",
    styleTag: "BOMB_SURGE",
    descriptionZh: "热衷炸弹翻倍与王炸压场，面对跳过和 +牌链毫不手软直接轰炸。",
    temperature: 0.72,
    passBias: -0.55,
    skipBombBias: 1.1,
    starveColorWeight: 0.35,
    bidBias: 0.2,
    doubleBias: 0.35,
    weights: [1.9, 1.55, 1.25, 1.1, 0.6, 1.65, 1.25, 1.65, 2.35, 1.45, 1.65, 1.25, 1.45, 1.95],
  },
  h_q_judith: {
    version: 1,
    styleId: "h_q_judith",
    styleNameZh: "朱迪丝残局刺客",
    styleTag: "ENDGAME_SNIPER",
    descriptionZh: "前半局极度克制保留大牌与功能牌，残局突然连发致命绝杀。",
    temperature: 0.62,
    passBias: 0.25,
    skipBombBias: 0.65,
    starveColorWeight: 0.62,
    bidBias: -0.1,
    doubleBias: 0.4,
    weights: [1.75, 1.1, 1.45, 1.35, 1.35, 1.45, 1.55, 1.25, 1.85, 0.55, 1.35, 2.25, 1.25, 2.35],
  },
  d_q_rachel: {
    version: 1,
    styleId: "d_q_rachel",
    styleNameZh: "拉结滤牌调度师",
    styleTag: "HAND_SCULPT",
    descriptionZh: "极致追求减少手牌轮次，前期敢于适度过牌补 UNO 牌凑成丝滑牌型。",
    temperature: 0.78,
    passBias: 0.45,
    skipBombBias: -0.15,
    starveColorWeight: 0.22,
    bidBias: -0.25,
    doubleBias: -0.2,
    weights: [2.35, 1.45, 1.65, 1.75, 0.65, 1.05, 1.05, 1.15, 1.35, 0.55, 1.85, 1.55, 1.35, 1.45],
  },
  s_j_ogier: {
    version: 1,
    styleId: "s_j_ogier",
    styleNameZh: "奥吉尔逆风翻盘手",
    styleTag: "CHAIN_REVERSAL",
    descriptionZh: "越是危机越敢加码，偏爱反转方向与 +2/+4 叠叠乐打乱全场。",
    temperature: 1.0,
    passBias: -1.25,
    skipBombBias: 0.95,
    starveColorWeight: 0.48,
    bidBias: 0.85,
    doubleBias: 0.8,
    weights: [1.45, 1.45, 1.45, 1.15, 0.85, 1.85, 2.05, 2.25, 1.95, 1.25, 1.15, 0.65, 1.15, 1.85],
  },
  d_j_hector: {
    version: 1,
    styleId: "d_j_hector",
    styleNameZh: "赫克托铁壁队友",
    styleTag: "TEAM_GUARDIAN",
    descriptionZh: "农民配合大师：绝不顶撞低牌队友，善用反转送牌权并用功能牌卡死地主。",
    temperature: 0.65,
    passBias: -0.2,
    skipBombBias: 0.35,
    starveColorWeight: 0.45,
    bidBias: -0.35,
    doubleBias: 0.1,
    weights: [1.65, 1.25, 1.35, 1.25, 0.95, 1.45, 1.75, 1.35, 1.55, 0.75, 1.35, 1.35, 2.35, 1.65],
  },
  c_j_lancelot: {
    version: 1,
    styleId: "c_j_lancelot",
    styleNameZh: "兰斯洛特均衡骑士",
    styleTag: "BALANCED",
    descriptionZh: "攻防与控色全面均衡，无论地主还是农民都能稳健切换打法。",
    temperature: 0.68,
    passBias: -0.75,
    skipBombBias: 0.4,
    starveColorWeight: 0.45,
    bidBias: 0.35,
    doubleBias: 0.3,
    weights: [1.75, 1.45, 1.55, 1.45, 1.05, 1.55, 1.45, 1.45, 1.65, 0.95, 1.55, 1.35, 1.45, 1.65],
  },
  joker_red: {
    version: 1,
    styleId: "joker_red",
    styleNameZh: "红王混沌风暴",
    styleTag: "CHAOS_STORM",
    descriptionZh: "高变数疯狂施压，反转、跳过、+4 变色与炸弹交替轰炸让人捉摸不透。",
    temperature: 0.78,
    passBias: -0.52,
    skipBombBias: 0.75,
    starveColorWeight: 0.65,
    bidBias: -0.1,
    doubleBias: 0.0,
    weights: [1.95, 1.5, 1.65, 1.35, 1.55, 2.05, 2.1, 2.0, 2.0, 1.0, 1.5, 1.45, 1.5, 2.05],
  },
  joker_black: {
    version: 1,
    styleId: "joker_black",
    styleNameZh: "黑王冷血算牌师",
    styleTag: "COLD_COUNTER",
    descriptionZh: "低温精准算牌，通过公开弃牌推算对手缺色，极少失误且残局冷酷收割。",
    temperature: 0.45,
    passBias: -0.55,
    skipBombBias: 0.5,
    starveColorWeight: 0.82,
    bidBias: 0.25,
    doubleBias: 0.45,
    weights: [2.05, 1.35, 1.65, 1.85, 2.25, 1.55, 1.55, 1.45, 1.95, 0.85, 1.65, 1.95, 1.35, 1.95],
  },
};

/**
 * Iterated 14-style UNO AI policies trained via 1000 full self-play matches
 * (10 iterations × 100 matches, seedBase=20270101).
 */
/**
 * Iterated 14-style UNO AI policies trained via 1000 full self-play matches
 * (10 iterations × 100 matches, seedBase=20270101).
 */
/**
 * Iterated 14-style UNO AI policies trained via 1000 full self-play matches
 * (10 iterations × 100 matches, seedBase=20270101).
 */
/**
 * Iterated 14-style UNO AI policies trained via 1000 full self-play matches
 * (10 iterations × 100 matches, seedBase=20270101).
 */
export const UNO_AI_POLICIES: Readonly<Record<CharacterId, UnoAIPolicy>> = {
  lahire: {
    version: 11,
    styleId: "lahire",
    styleNameZh: "红心狂攻手",
    styleTag: "BLITZ",
    descriptionZh: "高频甩牌抢攻，热衷 +2/+4 连压，极少过牌摸牌。",
    temperature: 0.66,
    passBias: -0.622,
    skipBombBias: 0.429,
    starveColorWeight: 0.3252,
    bidBias: -0.1225,
    doubleBias: -0.1134,
    weights: [2.1048, 1.8646, 1.4786, 1.0668, 0.5419, 2.0253, 1.2754, 1.85, 1.8, 1.0029, 1.6019, 1.5127, 1.483, 2.1702],
  },
  caesar: {
    version: 11,
    styleId: "caesar",
    styleNameZh: "凯撒控色师",
    styleTag: "COLOR_LOCK",
    descriptionZh: "专注锁定己方优势花色并卡死下家缺色，用控色节奏压垮对手。",
    temperature: 0.72,
    passBias: -0.6675,
    skipBombBias: 0.1218,
    starveColorWeight: 0.7508,
    bidBias: 0.2556,
    doubleBias: 0.2569,
    weights: [1.6732, 1.2182, 1.6818, 2.2514, 1.9879, 1.4703, 1.4355, 1.2502, 1.4501, 0.725, 1.417, 1.199, 1.0632, 1.4303],
  },
  c_q_argine: {
    version: 11,
    styleId: "c_q_argine",
    styleNameZh: "阿金娜连锁专家",
    styleTag: "PURE_CHAIN",
    descriptionZh: "擅长用低点纯 UNO 牌一对一同色压大牌，高效清理散牌连环出击。",
    temperature: 0.66,
    passBias: -0.5266,
    skipBombBias: 0.1373,
    starveColorWeight: 0.4689,
    bidBias: -0.2839,
    doubleBias: -0.1506,
    weights: [2.0553, 1.615, 2.0603, 1.9001, 1.0486, 1.4695, 1.2889, 1.4, 1.55, 0.6498, 1.6321, 1.5659, 1.4438, 1.8754],
  },
  s_q_pallas: {
    version: 11,
    styleId: "s_q_pallas",
    styleNameZh: "帕拉斯反制陷阱师",
    styleTag: "COUNTER_TRAP",
    descriptionZh: "前期沉稳蓄炸弹与黑 +4，专等对手 +牌链与跳过牌时反手炸弹反噬。",
    temperature: 0.65,
    passBias: 0.1356,
    skipBombBias: 1.2793,
    starveColorWeight: 0.5825,
    bidBias: -0.1991,
    doubleBias: 0.2547,
    weights: [1.5581, 1.1254, 1.2296, 1.1899, 1.3237, 1.1457, 1.12, 1.4499, 2.3499, 0.452, 1.328, 1.8657, 1.483, 1.5935],
  },
  s_k_david: {
    version: 11,
    styleId: "s_k_david",
    styleNameZh: "大卫顺子节奏王",
    styleTag: "DDZ_COMBO",
    descriptionZh: "以顺子、连对、飞机等斗地主大牌型为主轴，UNO 牌仅作关键过桥。",
    temperature: 0.68,
    passBias: -0.3872,
    skipBombBias: 0.122,
    starveColorWeight: 0.3702,
    bidBias: -0.1609,
    doubleBias: -0.1966,
    weights: [1.9992, 1.5372, 1.1367, 0.9476, 0.592, 1.1663, 1.073, 1.15, 1.55, 0.7118, 2.3569, 1.7354, 1.4648, 1.6382],
  },
  h_k_charles: {
    version: 11,
    styleId: "h_k_charles",
    styleNameZh: "查理秩序掌控者",
    styleTag: "TEMPO_ORDER",
    descriptionZh: "精于反转与跳过调度出牌方向，牢牢掌握牌桌轮次与节奏秩序。",
    temperature: 0.68,
    passBias: -0.4247,
    skipBombBias: 0.5591,
    starveColorWeight: 0.5604,
    bidBias: 0.0342,
    doubleBias: 0.0315,
    weights: [1.8417, 1.0765, 1.3137, 1.5919, 1.2531, 1.4117, 2.1988, 1.2499, 1.5499, 0.7241, 1.4112, 1.5677, 1.5303, 1.4278],
  },
  c_k_alexandre: {
    version: 11,
    styleId: "c_k_alexandre",
    styleNameZh: "亚历山大轰炸机",
    styleTag: "BOMB_SURGE",
    descriptionZh: "热衷炸弹翻倍与王炸压场，面对跳过和 +牌链毫不手软直接轰炸。",
    temperature: 0.72,
    passBias: -0.5498,
    skipBombBias: 1.1,
    starveColorWeight: 0.3685,
    bidBias: -0.0391,
    doubleBias: 0.1731,
    weights: [1.768, 1.5214, 1.3863, 1.0746, 0.5771, 1.5645, 1.2617, 1.65, 2.35, 1.5207, 1.6582, 1.3682, 1.4484, 1.9761],
  },
  h_q_judith: {
    version: 11,
    styleId: "h_q_judith",
    styleNameZh: "朱迪丝残局刺客",
    styleTag: "ENDGAME_SNIPER",
    descriptionZh: "前半局极度克制保留大牌与功能牌，残局突然连发致命绝杀。",
    temperature: 0.62,
    passBias: 0.1878,
    skipBombBias: 0.5803,
    starveColorWeight: 0.6303,
    bidBias: -0.3318,
    doubleBias: 0.1823,
    weights: [1.8204, 1.1636, 1.3032, 1.428, 1.3571, 1.5694, 1.5358, 1.25, 1.8498, 0.542, 1.3733, 2.1505, 1.1728, 2.4297],
  },
  d_q_rachel: {
    version: 11,
    styleId: "d_q_rachel",
    styleNameZh: "拉结滤牌调度师",
    styleTag: "HAND_SCULPT",
    descriptionZh: "极致追求减少手牌轮次，前期敢于适度过牌补 UNO 牌凑成丝滑牌型。",
    temperature: 0.78,
    passBias: 0.509,
    skipBombBias: -0.2739,
    starveColorWeight: 0.2247,
    bidBias: -0.3356,
    doubleBias: -0.2981,
    weights: [2.4717, 1.3876, 1.7527, 1.7757, 0.6537, 1.1791, 1.0876, 1.1499, 1.3498, 0.5184, 1.8361, 1.6022, 1.3184, 1.5282],
  },
  s_j_ogier: {
    version: 11,
    styleId: "s_j_ogier",
    styleNameZh: "奥吉尔逆风翻盘手",
    styleTag: "CHAIN_REVERSAL",
    descriptionZh: "越是危机越敢加码，偏爱反转方向与 +2/+4 叠叠乐打乱全场。",
    temperature: 1,
    passBias: -1.285,
    skipBombBias: 0.8712,
    starveColorWeight: 0.4743,
    bidBias: 0.6144,
    doubleBias: 0.6226,
    weights: [1.4565, 1.6024, 1.373, 1.0305, 0.811, 1.8383, 2.0784, 2.25, 1.95, 1.2838, 1.3981, 0.7084, 1.165, 1.8354],
  },
  d_j_hector: {
    version: 11,
    styleId: "d_j_hector",
    styleNameZh: "赫克托铁壁队友",
    styleTag: "TEAM_GUARDIAN",
    descriptionZh: "农民配合大师：绝不顶撞低牌队友，善用反转送牌权并用功能牌卡死地主。",
    temperature: 0.65,
    passBias: -0.2092,
    skipBombBias: 0.4418,
    starveColorWeight: 0.4578,
    bidBias: -0.555,
    doubleBias: -0.0541,
    weights: [1.577, 1.408, 1.3604, 1.2434, 0.9602, 1.5152, 1.7804, 1.3498, 1.55, 0.8074, 1.5829, 1.3746, 2.1377, 1.8161],
  },
  c_j_lancelot: {
    version: 11,
    styleId: "c_j_lancelot",
    styleNameZh: "兰斯洛特均衡骑士",
    styleTag: "BALANCED",
    descriptionZh: "攻防与控色全面均衡，无论地主还是农民都能稳健切换打法。",
    temperature: 0.68,
    passBias: -0.767,
    skipBombBias: 0.4355,
    starveColorWeight: 0.4718,
    bidBias: 0.3699,
    doubleBias: 0.3521,
    weights: [1.7655, 1.4564, 1.5389, 1.473, 1.0851, 1.5304, 1.4219, 1.45, 1.65, 0.9903, 1.629, 1.371, 1.2968, 1.5914],
  },
  joker_red: {
    version: 11,
    styleId: "joker_red",
    styleNameZh: "红王混沌风暴",
    styleTag: "CHAOS_STORM",
    descriptionZh: "高变数疯狂施压，反转、跳过、+4 变色与炸弹交替轰炸让人捉摸不透。",
    temperature: 0.78,
    passBias: -0.402,
    skipBombBias: 0.8739,
    starveColorWeight: 0.6494,
    bidBias: -0.368,
    doubleBias: -0.2285,
    weights: [1.965, 1.3468, 1.5758, 1.3642, 1.5168, 2.1147, 2.1925, 2.0003, 2, 1.0022, 1.4641, 1.4789, 1.7761, 1.9626],
  },
  joker_black: {
    version: 11,
    styleId: "joker_black",
    styleNameZh: "黑王冷血算牌师",
    styleTag: "COLD_COUNTER",
    descriptionZh: "低温精准算牌，通过公开弃牌推算对手缺色，极少失误且残局冷酷收割。",
    temperature: 0.45,
    passBias: -0.5312,
    skipBombBias: 0.3791,
    starveColorWeight: 0.8226,
    bidBias: 0.0625,
    doubleBias: 0.3987,
    weights: [2.0572, 1.4382, 1.5312, 1.924, 2.2611, 1.4764, 1.4913, 1.45, 1.95, 0.8792, 1.7576, 1.9354, 1.2407, 1.9755],
  },
};

export const UNO_TRAINING_SUMMARY: UnoTrainingSummary = {
  totalMatches: 1000,
  iterations: 10,
  matchesPerIteration: 100,
  seedBase: 20270101,
  trainedAt: "2027-01-01T09:12:16.075Z",
  benchmarkVsPriorWinRate: 0.5333,
  benchmarkVsPriorAvgDelta: 23.04,
  styles: [
    { styleId: "h_q_judith", styleNameZh: "朱迪丝残局刺客", games: 207, wins: 132, winRate: 0.6377, avgScoreDelta: 71.47, landlordGames: 53, landlordWinRate: 0.4528, farmerGames: 154, farmerWinRate: 0.7013 },
    { styleId: "h_k_charles", styleNameZh: "查理秩序掌控者", games: 215, wins: 124, winRate: 0.5767, avgScoreDelta: 33.48, landlordGames: 74, landlordWinRate: 0.4595, farmerGames: 141, farmerWinRate: 0.6383 },
    { styleId: "lahire", styleNameZh: "红心狂攻手", games: 223, wins: 125, winRate: 0.5605, avgScoreDelta: -15.67, landlordGames: 68, landlordWinRate: 0.4853, farmerGames: 155, farmerWinRate: 0.5935 },
    { styleId: "s_q_pallas", styleNameZh: "帕拉斯反制陷阱师", games: 212, wins: 118, winRate: 0.5566, avgScoreDelta: 15.15, landlordGames: 70, landlordWinRate: 0.4857, farmerGames: 142, farmerWinRate: 0.5915 },
    { styleId: "c_k_alexandre", styleNameZh: "亚历山大轰炸机", games: 211, wins: 117, winRate: 0.5545, avgScoreDelta: 9.84, landlordGames: 76, landlordWinRate: 0.3816, farmerGames: 135, farmerWinRate: 0.6519 },
    { styleId: "d_j_hector", styleNameZh: "赫克托铁壁队友", games: 193, wins: 105, winRate: 0.544, avgScoreDelta: -18.82, landlordGames: 52, landlordWinRate: 0.4615, farmerGames: 141, farmerWinRate: 0.5745 },
    { styleId: "c_j_lancelot", styleNameZh: "兰斯洛特均衡骑士", games: 230, wins: 123, winRate: 0.5348, avgScoreDelta: -14.24, landlordGames: 80, landlordWinRate: 0.4625, farmerGames: 150, farmerWinRate: 0.5733 },
    { styleId: "c_q_argine", styleNameZh: "阿金娜连锁专家", games: 219, wins: 117, winRate: 0.5342, avgScoreDelta: -21.34, landlordGames: 69, landlordWinRate: 0.3478, farmerGames: 150, farmerWinRate: 0.62 },
    { styleId: "d_q_rachel", styleNameZh: "拉结滤牌调度师", games: 205, wins: 108, winRate: 0.5268, avgScoreDelta: 63.42, landlordGames: 69, landlordWinRate: 0.4638, farmerGames: 136, farmerWinRate: 0.5588 },
    { styleId: "joker_red", styleNameZh: "红王混沌风暴", games: 198, wins: 102, winRate: 0.5152, avgScoreDelta: -45.59, landlordGames: 56, landlordWinRate: 0.3036, farmerGames: 142, farmerWinRate: 0.5986 },
    { styleId: "s_k_david", styleNameZh: "大卫顺子节奏王", games: 242, wins: 124, winRate: 0.5124, avgScoreDelta: -1.59, landlordGames: 82, landlordWinRate: 0.3049, farmerGames: 160, farmerWinRate: 0.6188 },
    { styleId: "joker_black", styleNameZh: "黑王冷血算牌师", games: 219, wins: 106, winRate: 0.484, avgScoreDelta: -32.64, landlordGames: 87, landlordWinRate: 0.3678, farmerGames: 132, farmerWinRate: 0.5606 },
    { styleId: "s_j_ogier", styleNameZh: "奥吉尔逆风翻盘手", games: 210, wins: 101, winRate: 0.481, avgScoreDelta: -29.44, landlordGames: 86, landlordWinRate: 0.3488, farmerGames: 124, farmerWinRate: 0.5726 },
    { styleId: "caesar", styleNameZh: "凯撒控色师", games: 216, wins: 98, winRate: 0.4537, avgScoreDelta: -11.42, landlordGames: 78, landlordWinRate: 0.3205, farmerGames: 138, farmerWinRate: 0.529 },
  ],
};
