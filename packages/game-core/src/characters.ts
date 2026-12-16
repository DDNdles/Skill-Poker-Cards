import type {
  CharacterId,
  CharacterSkillState,
  CharlesDecreeId,
  CharlesDecreeInfo,
  PlayableCharacterId,
} from "./types.js";

export interface CharacterDefinition {
  readonly id: CharacterId;
  readonly cardCode: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly skillNameZh: string;
  readonly skillType: "passive" | "active" | "upcoming";
  readonly summary: string;
  readonly doubleEdgeNote: string;
  readonly playable: boolean;
  readonly accent: "blue" | "red" | "mint" | "ink";
  readonly suit: "S" | "H" | "D" | "C" | "JOKER";
  /** Preferred character SVG path */
  readonly svgPath: string;
  /** Guaranteed fallback SVG path */
  readonly fallbackSvgPath: string;
  readonly courtCardId: string;
}

export const CHARLES_DECREES: readonly CharlesDecreeInfo[] = Object.freeze([
  {
    id: "short_straight",
    label: "四连御道",
    shortLabel: "4张成顺·含2",
    description: "全场顺子门槛降至 4 张即可成顺（如 5-6-7-8），且允许 2 接在 A 后（如 J-Q-K-A-2）。",
  },
  {
    id: "two_pair_chain",
    label: "双骑连对",
    shortLabel: "2连对可出",
    description: "全场连对门槛降至 2 连对即可出（如 66-77、QQ-KK），不再需要 3 连对。",
  },
  {
    id: "king_decree_skip",
    label: "王权敕封",
    shortLabel: "出K封下家",
    description: "任意玩家打出含 K 的非王炸牌型时，立即封锁下家本墩出牌权（跳过下家由下下家接牌）。",
  },
  {
    id: "heavy_combo_double",
    label: "帝国重赏",
    shortLabel: "长牌×2·查理+1",
    description: "全场打出 ≥5 张非炸弹长牌型时本局倍率 ×2；查理先手领出顺子/连对/飞机时主点额外 +1 阶。",
  },
]);

const DECREE_MAP = new Map<CharlesDecreeId, CharlesDecreeInfo>(
  CHARLES_DECREES.map((d) => [d.id, d]),
);

export function getCharlesDecreeInfo(id: CharlesDecreeId): CharlesDecreeInfo {
  return DECREE_MAP.get(id) ?? CHARLES_DECREES[0]!;
}

export const PLAYABLE_CHARACTER_IDS: readonly PlayableCharacterId[] = [
  "lahire",
  "caesar",
  "c_q_argine",
  "s_q_pallas",
  "s_k_david",
  "h_k_charles",
  "c_k_alexandre",
  "h_q_judith",
  "d_q_rachel",
  "s_j_ogier",
  "d_j_hector",
  "c_j_lancelot",
  "joker_red",
  "joker_black",
] as const;

export const CHARACTER_REGISTRY: readonly CharacterDefinition[] = Object.freeze([
  {
    id: "lahire",
    cardCode: "♥J",
    nameZh: "拉海尔",
    nameEn: "LA HIRE",
    skillNameZh: "狂热冲锋 · 双接",
    skillType: "passive",
    summary: "农民累计出 13 张觉醒，地主 10 张。觉醒后出牌，接牌者须连出两手压过该牌（第二手无需盖过第一手，留两手中更大者给下家；下家过则顺延下下家），炸弹/王炸可无视双接。",
    doubleEdgeNote: "无差别压制后续接牌者，顺位在前的队友同样会被迫双接。",
    playable: true,
    accent: "blue",
    suit: "H",
    svgPath: "assets/characters/la-hire.svg",
    fallbackSvgPath: "assets/characters/la-hire.svg",
    courtCardId: "H-J",
  },
  {
    id: "caesar",
    cardCode: "♦K",
    nameZh: "凯撒",
    nameEn: "CAESAR",
    skillNameZh: "分而治之",
    skillType: "active",
    summary: "每局 2 次主动发动、共 4 张削牌额度，在响应窗口内剪去桌牌改写当前牌型。",
    doubleEdgeNote: "剩余桌牌须仍构成合法牌型，额度有限不可滥剪。",
    playable: true,
    accent: "red",
    suit: "D",
    svgPath: "assets/characters/caesar.svg",
    fallbackSvgPath: "assets/characters/caesar.svg",
    courtCardId: "D-K",
  },
  {
    id: "c_q_argine",
    cardCode: "♣Q",
    nameZh: "阿金尼",
    nameEn: "ARGINE",
    skillNameZh: "密文重铸",
    skillType: "passive",
    summary: "每局从手牌已有的牌型或单牌中指定觉醒任务，打出后觉醒获 6 次重铸：每次出牌复制 1 张已有字母牌（J/Q/K/A）入手。",
    doubleEdgeNote: "复制入手会拖慢尾手清牌节奏，需把握爆发与收尾时机。",
    playable: true,
    accent: "mint",
    suit: "C",
    svgPath: "assets/characters/c-q-argine.svg",
    fallbackSvgPath: "assets/characters/c-q-argine.svg",
    courtCardId: "C-Q",
  },
  {
    id: "s_q_pallas",
    cardCode: "♠Q",
    nameZh: "帕拉斯",
    nameEn: "PALLAS",
    skillNameZh: "智计伏兵",
    skillType: "active",
    summary: "开局暗置标记最多 2 张陷阱牌；他人接住含陷阱的牌时，其所出牌权直接归帕拉斯所有。",
    doubleEdgeNote: "敌友无差别触发，队友顺手接牌也会被强行夺权。",
    playable: true,
    accent: "blue",
    suit: "S",
    svgPath: "assets/characters/s-q-pallas.svg",
    fallbackSvgPath: "assets/characters/s-q-pallas.svg",
    courtCardId: "S-Q",
  },
  {
    id: "s_k_david",
    cardCode: "♠K",
    nameZh: "大卫",
    nameEn: "DAVID",
    skillNameZh: "竖琴跳音",
    skillType: "passive",
    summary: "所有连续链牌型（顺子、连对、飞机）均支持「隔一个」公差为 2 的跳格打法（如 33-55-77、3-5-7-9-J、333-555），同时保留全部常规合法牌型。",
    doubleEdgeNote: "跳格链按顶张与常规链比大小，手牌组合繁多易分散拆牌节奏。",
    playable: true,
    accent: "blue",
    suit: "S",
    svgPath: "assets/characters/s-k-david.svg",
    fallbackSvgPath: "assets/characters/s-k-david.svg",
    courtCardId: "S-K",
  },
  {
    id: "h_k_charles",
    cardCode: "♥K",
    nameZh: "查理",
    nameEn: "CHARLES",
    skillNameZh: "律法雕刻",
    skillType: "active",
    summary: "开局底牌定后从 3 条备选敕令中钦定 1 条刻桌；此外每局有 3 次改敕机会，轮到自己出牌时可在全部 4 条敕令间转换（4张成顺/2连对/出K封下家/长牌×2）。",
    doubleEdgeNote: "敕令对全场公平生效，转换时机不当可能反成资敌。",
    playable: true,
    accent: "red",
    suit: "H",
    svgPath: "assets/characters/h-k-charles.svg",
    fallbackSvgPath: "assets/characters/h-k-charles.svg",
    courtCardId: "H-K",
  },
  {
    id: "c_k_alexandre",
    cardCode: "♣K",
    nameZh: "亚历山大",
    nameEn: "ALEXANDRE",
    skillNameZh: "圣数斩墩",
    skillType: "passive",
    summary: "每局至多 2 次：打出面值和为 3 的倍数（A=1，不含王）或包含 8 的合法牌型时，立刻清桌并继续自由领出。",
    doubleEdgeNote: "斩墩后的紧接领出禁止出单张（仅剩单张可出时豁免）。",
    playable: true,
    accent: "ink",
    suit: "C",
    svgPath: "assets/characters/c-k-alexandre.svg",
    fallbackSvgPath: "assets/characters/c-k-alexandre.svg",
    courtCardId: "C-K",
  },
  {
    id: "h_q_judith",
    cardCode: "♥Q",
    nameZh: "朱迪斯",
    nameEn: "JUDITH",
    skillNameZh: "带刺蔷薇",
    skillType: "passive",
    summary: "被动 3 次：打出的牌被对手用高出 ≥4 个点阶的大牌或炸弹强行压死时，二选一：①随机从对手手牌抽走 1 张；②从自己手牌弃 1 张塞给对手。",
    doubleEdgeNote: "随机抽牌可能拿到废牌拖慢清手，弃牌塞人也可能帮对手凑对或补顺。",
    playable: true,
    accent: "red",
    suit: "H",
    svgPath: "assets/characters/h-q-judith.svg",
    fallbackSvgPath: "assets/characters/h-q-judith.svg",
    courtCardId: "H-Q",
  },
  {
    id: "d_q_rachel",
    cardCode: "♦Q",
    nameZh: "拉结",
    nameEn: "RACHEL",
    skillNameZh: "剪纸拼贴",
    skillType: "active",
    summary: "仅限先手发动（每局 2 次）：凭空随机生成 3 张牌预览，任选 0/1/2/3 张拿走（可全不要），拿走的牌必须在本手全打出。",
    doubleEdgeNote: "只能先手触发，拿走的牌必须当场全部打光，不可留存。",
    playable: true,
    accent: "mint",
    suit: "D",
    svgPath: "assets/characters/d-q-rachel.svg",
    fallbackSvgPath: "assets/characters/d-q-rachel.svg",
    courtCardId: "D-Q",
  },
  {
    id: "s_j_ogier",
    cardCode: "♠J",
    nameZh: "奥吉尔",
    nameEn: "OGIER",
    skillNameZh: "逆转革命",
    skillType: "active",
    summary: "每局 2 次，任意时刻均可立即发动：宣言全局革命，本局普通牌大小倒转（3 最大、2 最小，双王不变）；再次发动可切回正常秩序。",
    doubleEdgeNote: "全局同步倒转，自己与队友的大牌同样会沦为垫底，需把握反转时机。",
    playable: true,
    accent: "ink",
    suit: "S",
    svgPath: "assets/characters/s-j-ogier.svg",
    fallbackSvgPath: "assets/characters/s-j-ogier.svg",
    courtCardId: "S-J",
  },
  {
    id: "d_j_hector",
    cardCode: "♦J",
    nameZh: "赫克托",
    nameEn: "HECTOR",
    skillNameZh: "焚稿升阶",
    skillType: "active",
    summary: "每局 2 次：出牌时额外明牌弃 1–2 张废牌，每张使本次主牌虚拟点数 +2（上限 2）。",
    doubleEdgeNote: "焚毁的废牌向全场明示，直接暴露手牌断层。",
    playable: true,
    accent: "red",
    suit: "D",
    svgPath: "assets/characters/d-j-hector.svg",
    fallbackSvgPath: "assets/characters/d-j-hector.svg",
    courtCardId: "D-J",
  },
  {
    id: "c_j_lancelot",
    cardCode: "♣J",
    nameZh: "兰斯洛特",
    nameEn: "LANCELOT",
    skillNameZh: "纹章同色",
    skillType: "passive",
    summary: "无限次被动：打出过红牌与黑牌后觉醒（一手含红黑牌直接觉醒）。觉醒后每次出牌，他人接牌（非炸弹）必须匹配相同色型。",
    doubleEdgeNote: "开局未觉醒无效果；觉醒后同色锁对队友与自己同样生效。",
    playable: true,
    accent: "mint",
    suit: "C",
    svgPath: "assets/characters/c-j-lancelot.svg",
    fallbackSvgPath: "assets/characters/c-j-lancelot.svg",
    courtCardId: "C-J",
  },
  {
    id: "joker_red",
    cardCode: "大王",
    nameZh: "红王",
    nameEn: "RED JOKER",
    skillNameZh: "百变小丑",
    skillType: "active",
    summary: "主动 2 次：出牌时可将手里的 1 张普通牌伪装成任意普通点数（3~2），用来凑顺子/连对/飞机/三带/四带（不可用来凑炸弹或王炸）。",
    doubleEdgeNote: "每局仅限 2 次且不可伪装成炸弹，需要挑最关键的断档牌型出手。",
    playable: true,
    accent: "red",
    suit: "JOKER",
    svgPath: "assets/characters/joker-red.svg",
    fallbackSvgPath: "assets/characters/joker-red.svg",
    courtCardId: "JOKER-RED",
  },
  {
    id: "joker_black",
    cardCode: "小王",
    nameZh: "黑王",
    nameEn: "BLACK JOKER",
    skillNameZh: "薛定谔的明牌",
    skillType: "active",
    summary: "每局 2 次：打出 1–5 张牌并以所宣言的合法压制牌型明牌示众（真假随意），对手响应窗口可选放行或质疑真伪。",
    doubleEdgeNote: "撒谎被质疑揭穿须倒收本手与上一手牌；说真话被质疑则令质疑者本墩禁出。",
    playable: true,
    accent: "ink",
    suit: "JOKER",
    svgPath: "assets/characters/joker-black.svg",
    fallbackSvgPath: "assets/characters/joker-black.svg",
    courtCardId: "JOKER-BLACK",
  },
]);

const CHARACTER_MAP = new Map<CharacterId, CharacterDefinition>(
  CHARACTER_REGISTRY.map((entry) => [entry.id, entry]),
);

const PLAYABLE_SET = new Set<string>(PLAYABLE_CHARACTER_IDS);

export function getCharacterDefinition(id: CharacterId): CharacterDefinition {
  const found = CHARACTER_MAP.get(id);
  if (found) return found;
  return CHARACTER_REGISTRY[0]!;
}

export function isPlayableCharacterId(id: string): id is PlayableCharacterId {
  return PLAYABLE_SET.has(id);
}

export function createInitialSkillState(characterId: CharacterId): CharacterSkillState {
  switch (characterId) {
    case "lahire":
      return { kind: "lahire", progress: 0, threshold: 13, awakened: false };
    case "caesar":
      return { kind: "caesar", charges: 2, maxCharges: 2, quota: 4, maxQuota: 4 };
    case "c_q_argine":
      return {
        kind: "argine",
        mission: null,
        awakened: false,
        chargesLeft: 0,
        maxCharges: 6,
        generatedCount: 0,
      };
    case "s_q_pallas":
      return {
        kind: "pallas",
        setupDone: false,
        maxTraps: 2,
        trappedCardIds: [],
        placedCount: 0,
        triggeredCount: 0,
      };
    case "s_j_ogier":
      return { kind: "ogier", charges: 2, maxCharges: 2 };
    case "c_j_lancelot":
      return { kind: "lancelot", seenRed: false, seenBlack: false, seenMixed: false, awakened: false };
    case "c_k_alexandre":
      return { kind: "alexandre", triggersLeft: 2, maxTriggers: 2, noSingleNextLead: false };
    case "d_q_rachel":
      return { kind: "rachel", charges: 2, maxCharges: 2, draftPool: [], mandatoryCardIds: [] };
    case "s_k_david":
      return { kind: "david", allowStep2Chains: true };
    case "d_j_hector":
      return { kind: "hector", charges: 2, maxCharges: 2 };
    case "joker_red":
      return { kind: "joker_red", charges: 2, maxCharges: 2, usedCount: 0 };
    case "joker_black":
      return { kind: "joker_black", charges: 2, maxCharges: 2 };
    case "h_q_judith":
      return { kind: "judith", chargesLeft: 3, maxCharges: 3, triggersCount: 0 };
    case "h_k_charles":
      return {
        kind: "charles",
        setupDone: false,
        offeredDecrees: [],
        chosenDecree: null,
        switchesLeft: 3,
        maxSwitches: 3,
      };
  }
}
