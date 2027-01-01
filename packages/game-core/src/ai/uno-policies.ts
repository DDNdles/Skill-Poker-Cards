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
    temperature: 1.05,
    passBias: -1.45,
    skipBombBias: 0.55,
    starveColorWeight: 0.25,
    bidBias: 1.15,
    doubleBias: 0.95,
    weights: [1.55, 1.95, 1.35, 0.85, 0.35, 2.05, 1.15, 1.85, 1.55, 1.35, 1.25, 0.35, 0.75, 1.85],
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
    temperature: 0.85,
    passBias: -1.1,
    skipBombBias: 0.15,
    starveColorWeight: 0.42,
    bidBias: 0.35,
    doubleBias: 0.2,
    weights: [1.75, 1.55, 2.35, 1.75, 0.95, 1.35, 1.15, 1.35, 1.25, 0.65, 1.05, 1.25, 1.2, 1.55],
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
    temperature: 0.72,
    passBias: -0.55,
    skipBombBias: 0.2,
    starveColorWeight: 0.32,
    bidBias: 0.65,
    doubleBias: 0.5,
    weights: [1.95, 1.65, 0.95, 0.95, 0.55, 1.15, 0.95, 1.1, 1.35, 0.85, 2.35, 1.35, 1.1, 1.45],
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
    temperature: 0.95,
    passBias: -1.15,
    skipBombBias: 1.45,
    starveColorWeight: 0.3,
    bidBias: 1.25,
    doubleBias: 1.35,
    weights: [1.45, 1.55, 1.15, 0.95, 0.45, 1.65, 1.15, 1.65, 2.25, 2.15, 1.45, 0.45, 0.85, 1.75],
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
    temperature: 1.35,
    passBias: -1.35,
    skipBombBias: 1.15,
    starveColorWeight: 0.65,
    bidBias: 1.05,
    doubleBias: 1.1,
    weights: [1.35, 1.55, 1.65, 1.15, 1.45, 2.15, 2.15, 2.15, 1.85, 1.65, 1.05, 0.35, 0.85, 1.75],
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
export const UNO_AI_POLICIES: Readonly<Record<CharacterId, UnoAIPolicy>> = {
  lahire: {
    version: 11,
    styleId: "lahire",
    styleNameZh: "红心狂攻手",
    styleTag: "BLITZ",
    descriptionZh: "高频甩牌抢攻，热衷 +2/+4 连压，极少过牌摸牌。",
    temperature: 1.05,
    passBias: -1.4465,
    skipBombBias: 0.5822,
    starveColorWeight: 0.2489,
    bidBias: 1.0032,
    doubleBias: 0.801,
    weights: [1.4988, 2.035, 1.3048, 0.8287, 0.306, 1.9974, 0.9296, 1.85, 1.55, 1.3572, 1.4461, 0.4861, 0.7049, 1.8251],
  },
  caesar: {
    version: 11,
    styleId: "caesar",
    styleNameZh: "凯撒控色师",
    styleTag: "COLOR_LOCK",
    descriptionZh: "专注锁定己方优势花色并卡死下家缺色，用控色节奏压垮对手。",
    temperature: 0.72,
    passBias: -0.6543,
    skipBombBias: 0.2061,
    starveColorWeight: 0.724,
    bidBias: 0.4461,
    doubleBias: 0.3987,
    weights: [1.8395, 1.3166, 1.5871, 2.2116, 1.9604, 1.461, 1.3515, 1.25, 1.45, 0.7288, 1.4442, 1.0884, 1.0342, 1.4315],
  },
  c_q_argine: {
    version: 11,
    styleId: "c_q_argine",
    styleNameZh: "阿金娜连锁专家",
    styleTag: "PURE_CHAIN",
    descriptionZh: "擅长用低点纯 UNO 牌一对一同色压大牌，高效清理散牌连环出击。",
    temperature: 0.85,
    passBias: -1.1777,
    skipBombBias: 0.1642,
    starveColorWeight: 0.4499,
    bidBias: 0.0667,
    doubleBias: -0.0282,
    weights: [1.7569, 1.6753, 2.3573, 1.5869, 0.9421, 1.532, 1.1451, 1.35, 1.25, 0.5495, 1.1586, 1.2381, 1.0853, 1.6162],
  },
  s_q_pallas: {
    version: 11,
    styleId: "s_q_pallas",
    styleNameZh: "帕拉斯反制陷阱师",
    styleTag: "COUNTER_TRAP",
    descriptionZh: "前期沉稳蓄炸弹与黑 +4，专等对手 +牌链与跳过牌时反手炸弹反噬。",
    temperature: 0.65,
    passBias: 0.2134,
    skipBombBias: 1.2382,
    starveColorWeight: 0.5968,
    bidBias: -0.2804,
    doubleBias: 0.2439,
    weights: [1.5661, 0.9897, 1.333, 1.1729, 1.3702, 1.1435, 1.1235, 1.4486, 2.3492, 0.4873, 1.3412, 2.004, 1.4721, 1.6474],
  },
  s_k_david: {
    version: 11,
    styleId: "s_k_david",
    styleNameZh: "大卫顺子节奏王",
    styleTag: "DDZ_COMBO",
    descriptionZh: "以顺子、连对、飞机等斗地主大牌型为主轴，UNO 牌仅作关键过桥。",
    temperature: 0.72,
    passBias: -0.5579,
    skipBombBias: 0.1818,
    starveColorWeight: 0.3228,
    bidBias: 0.5108,
    doubleBias: 0.4993,
    weights: [2.057, 1.6074, 0.7981, 0.8815, 0.545, 1.0345, 1.0208, 1.1, 1.35, 0.8917, 2.404, 1.2511, 1.2116, 1.4212],
  },
  h_k_charles: {
    version: 11,
    styleId: "h_k_charles",
    styleNameZh: "查理秩序掌控者",
    styleTag: "TEMPO_ORDER",
    descriptionZh: "精于反转与跳过调度出牌方向，牢牢掌握牌桌轮次与节奏秩序。",
    temperature: 0.68,
    passBias: -0.4865,
    skipBombBias: 0.5175,
    starveColorWeight: 0.5563,
    bidBias: 0.1856,
    doubleBias: 0.2991,
    weights: [1.7127, 1.2387, 1.3068, 1.6, 1.2382, 1.292, 2.3223, 1.2499, 1.55, 0.7451, 1.5001, 1.6315, 1.3345, 1.4363],
  },
  c_k_alexandre: {
    version: 11,
    styleId: "c_k_alexandre",
    styleNameZh: "亚历山大轰炸机",
    styleTag: "BOMB_SURGE",
    descriptionZh: "热衷炸弹翻倍与王炸压场，面对跳过和 +牌链毫不手软直接轰炸。",
    temperature: 0.95,
    passBias: -1.1621,
    skipBombBias: 1.437,
    starveColorWeight: 0.3244,
    bidBias: 0.9625,
    doubleBias: 1.1421,
    weights: [1.5574, 1.5117, 1.0691, 0.9277, 0.4572, 1.6622, 1.2403, 1.65, 2.25, 2.1273, 1.477, 0.5197, 0.7542, 1.7634],
  },
  h_q_judith: {
    version: 11,
    styleId: "h_q_judith",
    styleNameZh: "朱迪丝残局刺客",
    styleTag: "ENDGAME_SNIPER",
    descriptionZh: "前半局极度克制保留大牌与功能牌，残局突然连发致命绝杀。",
    temperature: 0.62,
    passBias: 0.2418,
    skipBombBias: 0.5232,
    starveColorWeight: 0.6249,
    bidBias: -0.1981,
    doubleBias: 0.2877,
    weights: [1.9341, 1.1106, 1.338, 1.4122, 1.3686, 1.4176, 1.6307, 1.2497, 1.8499, 0.4551, 1.3397, 2.0965, 1.4554, 2.3081],
  },
  d_q_rachel: {
    version: 11,
    styleId: "d_q_rachel",
    styleNameZh: "拉结滤牌调度师",
    styleTag: "HAND_SCULPT",
    descriptionZh: "极致追求减少手牌轮次，前期敢于适度过牌补 UNO 牌凑成丝滑牌型。",
    temperature: 0.78,
    passBias: 0.5052,
    skipBombBias: -0.3213,
    starveColorWeight: 0.2277,
    bidBias: -0.1466,
    doubleBias: -0.0535,
    weights: [2.3853, 1.358, 1.7023, 1.5893, 0.6261, 1.1651, 1.1012, 1.1495, 1.3499, 0.5075, 2.019, 1.6429, 1.4497, 1.5446],
  },
  s_j_ogier: {
    version: 11,
    styleId: "s_j_ogier",
    styleNameZh: "奥吉尔逆风翻盘手",
    styleTag: "CHAIN_REVERSAL",
    descriptionZh: "越是危机越敢加码，偏爱反转方向与 +2/+4 叠叠乐打乱全场。",
    temperature: 1,
    passBias: -1.2613,
    skipBombBias: 0.9459,
    starveColorWeight: 0.494,
    bidBias: 0.6219,
    doubleBias: 0.6245,
    weights: [1.6018, 1.43, 1.3311, 1.2136, 0.7954, 1.7998, 2.1771, 2.2501, 1.95, 1.2812, 1.2296, 0.6149, 1.1039, 1.8094],
  },
  d_j_hector: {
    version: 11,
    styleId: "d_j_hector",
    styleNameZh: "赫克托铁壁队友",
    styleTag: "TEAM_GUARDIAN",
    descriptionZh: "农民配合大师：绝不顶撞低牌队友，善用反转送牌权并用功能牌卡死地主。",
    temperature: 0.65,
    passBias: -0.2248,
    skipBombBias: 0.411,
    starveColorWeight: 0.4427,
    bidBias: -0.3962,
    doubleBias: 0.2164,
    weights: [1.6822, 1.3351, 1.3747, 1.0769, 0.9368, 1.4927, 1.646, 1.3468, 1.55, 0.7858, 1.5568, 1.3798, 2.1722, 1.7873],
  },
  c_j_lancelot: {
    version: 11,
    styleId: "c_j_lancelot",
    styleNameZh: "兰斯洛特均衡骑士",
    styleTag: "BALANCED",
    descriptionZh: "攻防与控色全面均衡，无论地主还是农民都能稳健切换打法。",
    temperature: 0.68,
    passBias: -0.7526,
    skipBombBias: 0.3063,
    starveColorWeight: 0.4719,
    bidBias: 0.24,
    doubleBias: 0.2379,
    weights: [1.6543, 1.5339, 1.4302, 1.5919, 1.063, 1.5638, 1.5305, 1.45, 1.65, 1.0177, 1.684, 1.3968, 1.4357, 1.6547],
  },
  joker_red: {
    version: 11,
    styleId: "joker_red",
    styleNameZh: "红王混沌风暴",
    styleTag: "CHAOS_STORM",
    descriptionZh: "高变数疯狂施压，反转、跳过、+4 变色与炸弹交替轰炸让人捉摸不透。",
    temperature: 1.35,
    passBias: -1.2746,
    skipBombBias: 1.1399,
    starveColorWeight: 0.6593,
    bidBias: 0.8385,
    doubleBias: 0.9647,
    weights: [1.488, 1.5395, 1.5308, 0.993, 1.4567, 2.1208, 2.1584, 2.1496, 1.85, 1.6394, 1.04, 0.3564, 0.9754, 1.7064],
  },
  joker_black: {
    version: 11,
    styleId: "joker_black",
    styleNameZh: "黑王冷血算牌师",
    styleTag: "COLD_COUNTER",
    descriptionZh: "低温精准算牌，通过公开弃牌推算对手缺色，极少失误且残局冷酷收割。",
    temperature: 0.45,
    passBias: -0.5455,
    skipBombBias: 0.5132,
    starveColorWeight: 0.8302,
    bidBias: 0.001,
    doubleBias: 0.3218,
    weights: [2.2386, 1.3444, 1.5339, 1.6372, 2.2271, 1.5501, 1.6307, 1.45, 1.95, 0.8659, 1.6218, 1.8714, 1.356, 1.9823],
  },
};

export const UNO_TRAINING_SUMMARY: UnoTrainingSummary = {
  totalMatches: 1000,
  iterations: 10,
  matchesPerIteration: 100,
  seedBase: 20270101,
  trainedAt: "2027-01-01T09:07:26.964Z",
  benchmarkVsPriorWinRate: 0.5467,
  benchmarkVsPriorAvgDelta: 19.57,
  styles: [
    { styleId: "h_q_judith", styleNameZh: "朱迪丝残局刺客", games: 207, wins: 134, winRate: 0.6473, avgScoreDelta: 202.72, landlordGames: 46, landlordWinRate: 0.5, farmerGames: 161, farmerWinRate: 0.6894 },
    { styleId: "d_q_rachel", styleNameZh: "拉结滤牌调度师", games: 205, wins: 128, winRate: 0.6244, avgScoreDelta: 84.63, landlordGames: 66, landlordWinRate: 0.6364, farmerGames: 139, farmerWinRate: 0.6187 },
    { styleId: "d_j_hector", styleNameZh: "赫克托铁壁队友", games: 193, wins: 118, winRate: 0.6114, avgScoreDelta: 90.69, landlordGames: 54, landlordWinRate: 0.537, farmerGames: 139, farmerWinRate: 0.6403 },
    { styleId: "s_j_ogier", styleNameZh: "奥吉尔逆风翻盘手", games: 210, wins: 124, winRate: 0.5905, avgScoreDelta: 34.22, landlordGames: 82, landlordWinRate: 0.4268, farmerGames: 128, farmerWinRate: 0.6953 },
    { styleId: "s_q_pallas", styleNameZh: "帕拉斯反制陷阱师", games: 212, wins: 122, winRate: 0.5755, avgScoreDelta: 6.13, landlordGames: 64, landlordWinRate: 0.4531, farmerGames: 148, farmerWinRate: 0.6284 },
    { styleId: "c_j_lancelot", styleNameZh: "兰斯洛特均衡骑士", games: 230, wins: 132, winRate: 0.5739, avgScoreDelta: 7.64, landlordGames: 73, landlordWinRate: 0.3973, farmerGames: 157, farmerWinRate: 0.6561 },
    { styleId: "h_k_charles", styleNameZh: "查理秩序掌控者", games: 215, wins: 112, winRate: 0.5209, avgScoreDelta: -20.53, landlordGames: 70, landlordWinRate: 0.4429, farmerGames: 145, farmerWinRate: 0.5586 },
    { styleId: "caesar", styleNameZh: "凯撒控色师", games: 216, wins: 112, winRate: 0.5185, avgScoreDelta: 39.34, landlordGames: 74, landlordWinRate: 0.4459, farmerGames: 142, farmerWinRate: 0.5563 },
    { styleId: "s_k_david", styleNameZh: "大卫顺子节奏王", games: 242, wins: 125, winRate: 0.5165, avgScoreDelta: -30.9, landlordGames: 87, landlordWinRate: 0.4253, farmerGames: 155, farmerWinRate: 0.5677 },
    { styleId: "joker_black", styleNameZh: "黑王冷血算牌师", games: 219, wins: 113, winRate: 0.516, avgScoreDelta: 38.57, landlordGames: 77, landlordWinRate: 0.3636, farmerGames: 142, farmerWinRate: 0.5986 },
    { styleId: "c_k_alexandre", styleNameZh: "亚历山大轰炸机", games: 211, wins: 99, winRate: 0.4692, avgScoreDelta: -102.66, landlordGames: 84, landlordWinRate: 0.3095, farmerGames: 127, farmerWinRate: 0.5748 },
    { styleId: "c_q_argine", styleNameZh: "阿金娜连锁专家", games: 219, wins: 102, winRate: 0.4658, avgScoreDelta: -69, landlordGames: 71, landlordWinRate: 0.2394, farmerGames: 148, farmerWinRate: 0.5743 },
    { styleId: "lahire", styleNameZh: "红心狂攻手", games: 223, wins: 96, winRate: 0.4305, avgScoreDelta: -133.58, landlordGames: 78, landlordWinRate: 0.2949, farmerGames: 145, farmerWinRate: 0.5034 },
    { styleId: "joker_red", styleNameZh: "红王混沌风暴", games: 198, wins: 83, winRate: 0.4192, avgScoreDelta: -129.06, landlordGames: 74, landlordWinRate: 0.2432, farmerGames: 124, farmerWinRate: 0.5242 },
  ],
};
