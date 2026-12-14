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
    id: "wild_five_bridge",
    label: "五阶通途",
    shortLabel: "5 桥顺",
    description: "全场组顺子时，允许用 5 填补任意 1 处断档（总长 5–12 张、不含 2/王）。",
  },
  {
    id: "king_blocks_two",
    label: "王权禁二",
    shortLabel: "K 禁 2",
    description: "任意玩家打出含 K 的非炸弹牌型后，本墩禁用含 2 的非炸弹牌压制（王/炸弹可破）。",
  },
  {
    id: "lead_variety",
    label: "百花齐放",
    shortLabel: "先手不重",
    description: "连续两次自由领出不得使用相同牌型（若手中仅剩该牌型则豁免）。",
  },
  {
    id: "long_combo_surge",
    label: "长阵加冕",
    shortLabel: "长牌 ×2",
    description: "全场任意玩家打出 ≥5 张非炸弹长牌型时，本局倍率额外 ×2（计入封顶）。",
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
    summary: "农民累计出 13 张觉醒，地主 10 张。觉醒后出牌，下家须连续接两手。",
    doubleEdgeNote: "无差别压制下家，顺位在前的队友同样会被迫双接。",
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
    summary: "每局随机指定牌型任务，打出后觉醒获 6 次重铸：每次出牌复制 1 张已有字母牌（J/Q/K/A）入手。",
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
    summary: "顺子改写为公差为 2 的跳格顺（如 3-5-7-9-J、4-6-8-10-Q），与常规顺子按顶张比大小。",
    doubleEdgeNote: "本局彻底禁止打出普通连续顺子（如 3-4-5-6-7）。",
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
    summary: "开局底牌定后，从 3 条随机帝国剪纸敕令中钦定 1 条刻桌，全场 3 人本局共守。",
    doubleEdgeNote: "敕令对全场公平生效，若对手手牌更契合则会反成资敌。",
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
    summary: "每局至多 3 次：打出面值和为 21（A=1）或含 8 的非单张合法牌型时，立刻清桌并继续自由领出。",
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
    summary: "被高 ≥4 阶大牌或炸弹压制时触发响应：可复制对手该手最小 1 张入手，或把你刚出的 1 张塞进对手手牌。",
    doubleEdgeNote: "拿牌会拖慢清手，塞牌有风险帮对手凑对或补顺。",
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
    summary: "仅限先手发动（每局 2 次）：凭空随机生成 3 张牌预览，任选 1/2/3 张拿走且必须在本手全打出。",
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
    summary: "每局 2 次：出牌时宣言革命，本墩清桌前普通牌大小倒转（3 最大、2 最小，双王不变）。",
    doubleEdgeNote: "全场同步倒转，自己与队友的大牌本墩内也会沦为垫底。",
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
    skillNameZh: "纹章锁色",
    skillType: "active",
    summary: "每局 3 次：先手领出单张或对子时锁定红/黑色，本墩后续非炸弹压牌须含同色牌。",
    doubleEdgeNote: "同墩内对自己和队友同样生效，可能反手卡住己方回接。",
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
    skillNameZh: "弄臣逆流",
    skillType: "passive",
    summary: "每次打出除单张与对子以外的合法牌型时，牌桌出牌顺序立即在顺/逆时针间反转。",
    doubleEdgeNote: "强制触发无开关，可能瞬间把队友或自己翻进不利顺位。",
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
    skillNameZh: "薛定谔的暗牌",
    skillType: "active",
    summary: "每局 2 次：扣置打出 1–5 张牌并宣言合法压制牌型（真假随意），对手响应窗口可选放行或掀牌质疑。",
    doubleEdgeNote: "撒谎被抓须倒收本手与上一手牌；说真话被质疑则令质疑者本墩禁出。",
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
      return { kind: "lancelot", charges: 3, maxCharges: 3 };
    case "c_k_alexandre":
      return { kind: "alexandre", triggersLeft: 3, maxTriggers: 3, noSingleNextLead: false };
    case "d_q_rachel":
      return { kind: "rachel", charges: 2, maxCharges: 2, draftPool: [], mandatoryCardIds: [] };
    case "s_k_david":
      return { kind: "david", stepStraightOnly: true };
    case "d_j_hector":
      return { kind: "hector", charges: 2, maxCharges: 2 };
    case "joker_red":
      return { kind: "joker_red", flipCount: 0 };
    case "joker_black":
      return { kind: "joker_black", charges: 2, maxCharges: 2 };
    case "h_q_judith":
      return { kind: "judith", triggersCount: 0 };
    case "h_k_charles":
      return { kind: "charles", setupDone: false, offeredDecrees: [], chosenDecree: null };
  }
}
