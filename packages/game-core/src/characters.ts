import type { CharacterId, CharacterSkillState, PlayableCharacterId } from "./types.js";

export interface CharacterDefinition {
  readonly id: CharacterId;
  readonly cardCode: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly skillNameZh: string;
  readonly skillType: "passive" | "active" | "upcoming";
  readonly summary: string;
  readonly playable: boolean;
  /** Preferred character SVG path (matches design/Prompt-3.md) */
  readonly svgPath: string;
  /** Guaranteed fallback SVG path in current design/assets/characters/ */
  readonly fallbackSvgPath: string;
  readonly courtCardId: string;
}

export const PLAYABLE_CHARACTER_IDS: readonly PlayableCharacterId[] = [
  "lahire",
  "caesar",
  "c_q_argine",
  "s_q_pallas",
] as const;

export const CHARACTER_REGISTRY: readonly CharacterDefinition[] = Object.freeze([
  {
    id: "lahire",
    cardCode: "♥J",
    nameZh: "拉海尔",
    nameEn: "LA HIRE",
    skillNameZh: "狂热冲锋 · 双接",
    skillType: "passive",
    summary: "己方农民累计出 13 张觉醒，做地主只需 10 张。觉醒后出牌，下家须连续接两手。",
    playable: true,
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
    playable: true,
    svgPath: "assets/characters/caesar.svg",
    fallbackSvgPath: "assets/characters/caesar.svg",
    courtCardId: "D-K",
  },
  {
    id: "s_k_david",
    cardCode: "♠K",
    nameZh: "大卫",
    nameEn: "DAVID",
    skillNameZh: "竖琴礼赞",
    skillType: "upcoming",
    summary: "巴黎正典黑桃 K，怀抱竖琴的君王（敬请期待）。",
    playable: false,
    svgPath: "assets/characters/s-k-david.svg",
    fallbackSvgPath: "assets/characters/s-k-david.svg",
    courtCardId: "S-K",
  },
  {
    id: "h_k_charles",
    cardCode: "♥K",
    nameZh: "查理",
    nameEn: "CHARLES",
    skillNameZh: "直剑敕令",
    skillType: "upcoming",
    summary: "巴黎正典红桃 K，右手直持长剑（敬请期待）。",
    playable: false,
    svgPath: "assets/characters/h-k-charles.svg",
    fallbackSvgPath: "assets/characters/h-k-charles.svg",
    courtCardId: "H-K",
  },
  {
    id: "c_k_alexandre",
    cardCode: "♣K",
    nameZh: "亚历山大",
    nameEn: "ALEXANDRE",
    skillNameZh: "雄狮徽章",
    skillType: "upcoming",
    summary: "巴黎正典梅花 K，肩胸佩狮头徽章（敬请期待）。",
    playable: false,
    svgPath: "assets/characters/c-k-alexandre.svg",
    fallbackSvgPath: "assets/characters/c-k-alexandre.svg",
    courtCardId: "C-K",
  },
  {
    id: "s_q_pallas",
    cardCode: "♠Q",
    nameZh: "帕拉斯",
    nameEn: "PALLAS",
    skillNameZh: "智计伏兵",
    skillType: "active",
    summary: "开局暗置标记最多 2 张陷阱牌；他人接住含陷阱的牌时，其所出牌权直接归帕拉斯所有。",
    playable: true,
    svgPath: "assets/characters/s-q-pallas.svg",
    fallbackSvgPath: "assets/characters/s-q-pallas.svg",
    courtCardId: "S-Q",
  },
  {
    id: "h_q_judith",
    cardCode: "♥Q",
    nameZh: "朱迪斯",
    nameEn: "JUDITH",
    skillNameZh: "蔷薇礼冠",
    skillType: "upcoming",
    summary: "巴黎正典红桃 Q，持红玫瑰的王后（敬请期待）。",
    playable: false,
    svgPath: "assets/characters/h-q-judith.svg",
    fallbackSvgPath: "assets/characters/h-q-judith.svg",
    courtCardId: "H-Q",
  },
  {
    id: "d_q_rachel",
    cardCode: "♦Q",
    nameZh: "拉结",
    nameEn: "RACHEL",
    skillNameZh: "三色堇囊",
    skillType: "upcoming",
    summary: "巴黎正典方块 Q，手执玫瑰与香囊（敬请期待）。",
    playable: false,
    svgPath: "assets/characters/d-q-rachel.svg",
    fallbackSvgPath: "assets/characters/d-q-rachel.svg",
    courtCardId: "D-Q",
  },
  {
    id: "c_q_argine",
    cardCode: "♣Q",
    nameZh: "阿金尼",
    nameEn: "ARGINE",
    skillNameZh: "密文重铸",
    skillType: "passive",
    summary: "每局随机指定牌型任务，打出后觉醒获 6 次重铸：每次出牌复制 1 张已有字母牌（J/Q/K/A）入手。",
    playable: true,
    svgPath: "assets/characters/c-q-argine.svg",
    fallbackSvgPath: "assets/characters/c-q-argine.svg",
    courtCardId: "C-Q",
  },
  {
    id: "s_j_ogier",
    cardCode: "♠J",
    nameZh: "奥吉尔",
    nameEn: "OGIER",
    skillNameZh: "猎犬随行",
    skillType: "upcoming",
    summary: "巴黎正典黑桃 J，执戟骑士伴猎犬（敬请期待）。",
    playable: false,
    svgPath: "assets/characters/s-j-ogier.svg",
    fallbackSvgPath: "assets/characters/s-j-ogier.svg",
    courtCardId: "S-J",
  },
  {
    id: "d_j_hector",
    cardCode: "♦J",
    nameZh: "赫克托",
    nameEn: "HECTOR",
    skillNameZh: "侧影长戟",
    skillType: "upcoming",
    summary: "巴黎正典唯一侧脸侍从（敬请期待）。",
    playable: false,
    svgPath: "assets/characters/d-j-hector.svg",
    fallbackSvgPath: "assets/characters/d-j-hector.svg",
    courtCardId: "D-J",
  },
  {
    id: "c_j_lancelot",
    cardCode: "♣J",
    nameZh: "兰斯洛特",
    nameEn: "LANCELOT",
    skillNameZh: "纹章长盾",
    skillType: "upcoming",
    summary: "巴黎正典梅花 J，执椭圆盾与长戟（敬请期待）。",
    playable: false,
    svgPath: "assets/characters/c-j-lancelot.svg",
    fallbackSvgPath: "assets/characters/c-j-lancelot.svg",
    courtCardId: "C-J",
  },
  {
    id: "joker_red",
    cardCode: "大王",
    nameZh: "红王",
    nameEn: "RED JOKER",
    skillNameZh: "漫游弄臣",
    skillType: "upcoming",
    summary: "三叉铃铛帽的漫游弄臣（敬请期待）。",
    playable: false,
    svgPath: "assets/characters/joker-red.svg",
    fallbackSvgPath: "assets/characters/joker-red.svg",
    courtCardId: "JOKER-RED",
  },
  {
    id: "joker_black",
    cardCode: "小王",
    nameZh: "黑王",
    nameEn: "BLACK JOKER",
    skillNameZh: "宫廷弄臣",
    skillType: "upcoming",
    summary: "双角铃铛帽的宫廷弄臣（敬请期待）。",
    playable: false,
    svgPath: "assets/characters/joker-black.svg",
    fallbackSvgPath: "assets/characters/joker-black.svg",
    courtCardId: "JOKER-BLACK",
  },
]);

const CHARACTER_MAP = new Map<CharacterId, CharacterDefinition>(
  CHARACTER_REGISTRY.map((entry) => [entry.id, entry]),
);

export function getCharacterDefinition(id: CharacterId): CharacterDefinition {
  const found = CHARACTER_MAP.get(id);
  if (found) return found;
  return CHARACTER_REGISTRY[0]!;
}

export function isPlayableCharacterId(id: string): id is PlayableCharacterId {
  return id === "lahire" || id === "caesar" || id === "c_q_argine" || id === "s_q_pallas";
}

export function createInitialSkillState(characterId: CharacterId): CharacterSkillState {
  if (characterId === "lahire") {
    return {
      kind: "lahire",
      progress: 0,
      threshold: 13,
      awakened: false,
    };
  }
  if (characterId === "caesar") {
    return {
      kind: "caesar",
      charges: 2,
      maxCharges: 2,
      quota: 4,
      maxQuota: 4,
    };
  }
  if (characterId === "c_q_argine") {
    return {
      kind: "argine",
      mission: null,
      awakened: false,
      chargesLeft: 0,
      maxCharges: 6,
      generatedCount: 0,
    };
  }
  if (characterId === "s_q_pallas") {
    return {
      kind: "pallas",
      setupDone: false,
      maxTraps: 2,
      trappedCardIds: [],
      placedCount: 0,
      triggeredCount: 0,
    };
  }
  return { kind: "none" };
}
