import {
  STANDARD_DECK,
  SUIT_SYMBOL,
  UNO_ACTION_LABEL_ZH,
  UNO_COLOR_LABEL_ZH,
  getCharacterDefinition,
  type Card,
  type CharacterId,
  type UnoColor,
} from "@skill-poker/game-core";

export function resolveAssetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  const cleanRel = relativePath.replace(/^\/+/, "");
  return `${normalizedBase}${cleanRel}`;
}

export const COURT_ART_MANIFEST: Readonly<Record<string, string>> = Object.freeze({
  "H-J": resolveAssetUrl("assets/cards/court/H-J-lahire.webp"),
  "D-K": resolveAssetUrl("assets/cards/court/D-K-caesar.webp"),
  "S-J": resolveAssetUrl("assets/cards/court/S-J.webp"),
  "S-Q": resolveAssetUrl("assets/cards/court/S-Q.webp"),
  "S-K": resolveAssetUrl("assets/cards/court/S-K.webp"),
  "H-Q": resolveAssetUrl("assets/cards/court/H-Q.webp"),
  "H-K": resolveAssetUrl("assets/cards/court/H-K.webp"),
  "D-J": resolveAssetUrl("assets/cards/court/D-J.webp"),
  "D-Q": resolveAssetUrl("assets/cards/court/D-Q.webp"),
  "C-J": resolveAssetUrl("assets/cards/court/C-J.webp"),
  "C-Q": resolveAssetUrl("assets/cards/court/C-Q.webp"),
  "C-K": resolveAssetUrl("assets/cards/court/C-K.webp"),
  "JOKER-RED": resolveAssetUrl("assets/cards/court/joker-red.webp"),
  "JOKER-BLACK": resolveAssetUrl("assets/cards/court/joker-black.webp"),
});

let defsInjected = false;

export function ensureCardSymbolDefs(): void {
  if (defsInjected) return;
  defsInjected = true;
  const definitions = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  definitions.setAttribute("width", "0");
  definitions.setAttribute("height", "0");
  definitions.setAttribute("aria-hidden", "true");
  definitions.innerHTML = `<defs>
    <symbol id="H" viewBox="0 0 32 32"><path d="M16 30C13 25 1 18 1 10A8 8 0 0 1 16 6a8 8 0 0 1 15 4c0 8-12 15-15 20"/></symbol>
    <symbol id="D" viewBox="0 0 32 32"><path d="M16 0 30 16 16 32 2 16Z"/></symbol>
    <symbol id="S" viewBox="0 0 32 32"><path d="M16 0C13 5 1 12 1 19 1 26 10 30 14.7 22L11 31H21L17.3 22C22 30 31 26 31 19 31 12 19 5 16 0"/></symbol>
    <symbol id="C" viewBox="0 0 32 32"><path d="M11 31 15 22C9 32 0 26 0 19a7 7 0 0 1 11-6C4-4 28-4 21 13a7 7 0 0 1 11 6c0 7-9 13-15 3l4 9Z"/></symbol>
    <symbol id="star" viewBox="0 0 32 32"><path d="m16 0 4 10 10-5-5 11 7 7-11-1-5 10-5-10-11 1 7-7L2 5l10 5Z"/></symbol>
    <pattern id="tiles" width="18" height="18" patternUnits="userSpaceOnUse">
      <path fill="none" stroke="#294E8F" stroke-width="1" d="m0 0 18 18m0-18L0 18"/>
      <path fill="#294E8F" d="m9 4 4 5-4 5-4-5Z"/>
    </pattern>
    <symbol id="back" viewBox="0 0 120 172">
      <rect x="6" y="6" width="108" height="160" rx="3" fill="none" stroke="#294E8F" stroke-width="2"/>
      <rect x="10" y="10" width="100" height="152" fill="url(#tiles)" stroke="#294E8F"/>
      <path d="M60 44 94 86 60 128 26 86Z" fill="#FDFDFB" stroke="#294E8F" stroke-width="2"/>
      <path fill="#294E8F" d="m60 50 5 25 15-9-8 15 17 5-17 5 8 15-15-9-5 25-5-25-15 9 8-15-17-5 17-5-8-15 15 9Z"/>
      <path fill="#FDFDFB" d="m60 78 6 8-6 8-6-8Z"/>
    </symbol>
  </defs>`;
  document.body.prepend(definitions);
}

function pip(suit: string, horizontal: number, vertical: number, size: number): string {
  const flip = vertical > 86 ? `transform="rotate(180 ${horizontal} ${vertical})"` : "";
  return `<use href="#${suit}" x="${horizontal - size / 2}" y="${vertical - size / 2}" width="${size}" height="${size}" ${flip}/>`;
}

function spots(card: Card): string {
  const suitSymbolId = card.suit === "JOKER" ? "star" : card.suit;
  if (card.rank === "A") return pip(suitSymbolId, 60, 86, 60);
  const count = Number(card.rank);
  if (!Number.isFinite(count)) return "";
  const rows =
    count < 4
      ? []
      : count < 6
        ? [47, 129]
        : count < 9
          ? [44, 86, 128]
          : [40, 70, 102, 132];
  const middle: Record<number, number[]> = {
    2: [42, 130],
    3: [42, 86, 130],
    5: [86],
    7: [62],
    8: [62, 110],
    9: [86],
    10: [55, 117],
  };
  return (
    rows.map((row) => pip(suitSymbolId, 41, row, 20) + pip(suitSymbolId, 79, row, 20)).join("") +
    (middle[count] ?? []).map((row) => pip(suitSymbolId, 60, row, count < 4 ? 26 : 20)).join("")
  );
}

function fallbackCourtSvg(card: Card): string {
  const suitSymbolId = card.suit === "JOKER" ? "star" : card.suit;
  const hatKey = card.suit === "JOKER" ? "JOKER" : card.rank;
  const hat: Record<string, string> = {
    J: `<path fill="var(--blue)" d="M19 40Q14 6 50 11L68 35 32 30Z"/><path fill="var(--red)" d="M45 13Q78-20 77 30L63 12 49 19Z"/>
      <path fill="var(--ink)" d="M75 99V15L80 4 84 15V99ZM67 73H91V78H67Z"/>`,
    K: `<path fill="var(--red)" d="M21 28 14 2 31 14 43 0 53 14 70 3 62 29Z"/>
      <path fill="var(--ink)" d="M69 105V25H74V105ZM74 29 87 16Q100 38 86 54L74 44Z"/>`,
    Q: `<path fill="var(--mint)" d="M18 29 16 7 34 17 42 2 53 16 69 8 63 29Z"/><path d="M74 98V63" stroke="var(--blue)" stroke-width="3"/><use href="#H" x="65" y="49" width="20" height="20" fill="var(--red)"/>`,
    JOKER: `<path fill="var(--red)" d="M2 34Q4-9 35 17L47 0 55 15Q92-3 88 33L71 16 61 36 25 35 15 15Z"/><path d="M9 68 21 91 34 78 49 95 66 73 81 82 62 60Z" fill="var(--mint)"/>`,
  };
  return `<svg class="fallback" viewBox="0 0 92 113"><path fill="var(--blue)" d="M0 113 9 81 35 62 53 63 83 96 84 113Z"/>
    <path fill="var(--ink)" d="M20 29 36 12 62 27 65 61 54 71 37 66 15 76 23 58 13 48Z"/>
    <path fill="var(--paper)" d="M24 28 52 31 43 47 45 56 24 56 24 49 15 46Z"/>
    <path d="M24 37H35L28 40Z"/>${hat[hatKey] ?? ""}${pip(suitSymbolId, 33, 94, 21)}</svg>`;
}

function getCanonicalArtKey(card: Card): string {
  if (card.suit === "JOKER") {
    return card.isRed ? "JOKER-RED" : "JOKER-BLACK";
  }
  return `${card.suit}-${card.rank}`;
}

const UNO_COLOR_THEME: Readonly<
  Record<UnoColor, { readonly bg: string; readonly rim: string; readonly accent: string; readonly cornerInk: string; readonly ovalInk: string }>
> = {
  red: { bg: "#D63B2F", rim: "#8E1F18", accent: "#E8564A", cornerInk: "#FDFDFB", ovalInk: "#C62820" },
  yellow: { bg: "#E7A814", rim: "#996A04", accent: "#F4C23D", cornerInk: "#1B1C1E", ovalInk: "#9E6400" },
  blue: { bg: "#2457B2", rim: "#153673", accent: "#3970CF", cornerInk: "#FDFDFB", ovalInk: "#1D4A9B" },
  green: { bg: "#1E8855", rim: "#105534", accent: "#2FA46C", cornerInk: "#FDFDFB", ovalInk: "#156C42" },
  wild: { bg: "#1D2026", rim: "#0B0D11", accent: "#2E3440", cornerInk: "#FDFDFB", ovalInk: "#1D2026" },
};

function buildUnoCardSvg(card: Card): string {
  const color: UnoColor = card.unoColor ?? "wild";
  const theme = UNO_COLOR_THEME[color];
  const isWild = color === "wild";
  const suitId = card.suit === "JOKER" ? "star" : card.suit;

  let cornerText = card.unoNumber !== undefined ? String(card.unoNumber) : "";
  let centerMarkup = "";

  if (card.unoAction === "draw4") {
    cornerText = "+4";
    centerMarkup = `
      <g transform="translate(60 86)">
        <rect x="-24" y="-22" width="22" height="32" rx="3" fill="#D63B2F" stroke="#FDFDFB" stroke-width="2" transform="rotate(-18 -13 -6)"/>
        <rect x="-12" y="-26" width="22" height="32" rx="3" fill="#E7A814" stroke="#FDFDFB" stroke-width="2" transform="rotate(-6 -1 -10)"/>
        <rect x="0" y="-22" width="22" height="32" rx="3" fill="#1E8855" stroke="#FDFDFB" stroke-width="2" transform="rotate(6 11 -6)"/>
        <rect x="10" y="-14" width="22" height="32" rx="3" fill="#2457B2" stroke="#FDFDFB" stroke-width="2" transform="rotate(18 21 2)"/>
        <text x="0" y="34" text-anchor="middle" font-size="22" font-weight="1000" fill="#1B1C1E" stroke="#FDFDFB" stroke-width="3" paint-order="stroke">+4</text>
      </g>`;
  } else if (card.unoAction === "draw2") {
    cornerText = "+2";
    centerMarkup = `
      <g transform="translate(60 86)">
        <rect x="-21" y="-24" width="24" height="34" rx="3.5" fill="${theme.bg}" stroke="#1B1C1E" stroke-width="2.5" transform="rotate(-12 -9 -7)"/>
        <rect x="-3" y="-16" width="24" height="34" rx="3.5" fill="${theme.bg}" stroke="#1B1C1E" stroke-width="2.5" transform="rotate(10 9 1)"/>
        <text x="0" y="35" text-anchor="middle" font-size="22" font-weight="1000" fill="${theme.ovalInk}" stroke="#FDFDFB" stroke-width="2" paint-order="stroke">+2</text>
      </g>`;
  } else if (card.unoAction === "skip") {
    cornerText = "停";
    centerMarkup = `
      <g transform="translate(60 82)">
        <circle cx="0" cy="0" r="24" fill="none" stroke="${theme.ovalInk}" stroke-width="7.5"/>
        <line x1="-17" y1="17" x2="17" y2="-17" stroke="${theme.ovalInk}" stroke-width="7.5" stroke-linecap="round"/>
        <text x="0" y="40" text-anchor="middle" font-size="16" font-weight="1000" fill="${theme.ovalInk}">跳过</text>
      </g>`;
  } else if (card.unoAction === "reverse") {
    cornerText = "反";
    centerMarkup = `
      <g transform="translate(60 82)">
        <path d="M-19 -6L4 -24V-13H18V-1H4V10Z" fill="${theme.ovalInk}" transform="rotate(-20)"/>
        <path d="M19 6L-4 24V13H-18V1H-4V-10Z" fill="${theme.ovalInk}" transform="rotate(-20)"/>
        <text x="0" y="40" text-anchor="middle" font-size="16" font-weight="1000" fill="${theme.ovalInk}">反转</text>
      </g>`;
  } else {
    const numStr = String(card.unoNumber ?? card.rank);
    const aliasBadge =
      card.unoNumber === 1
        ? `<rect x="42" y="114" width="36" height="17" rx="4" fill="#1B1C1E"/><text x="60" y="126.5" text-anchor="middle" font-size="11.5" font-weight="900" fill="#FDFDFB">= A</text>`
        : "";
    centerMarkup = `
      <text x="62" y="106" text-anchor="middle" font-size="60" font-weight="1000" fill="#1B1C1E" opacity="0.22">${numStr}</text>
      <text x="60" y="103" text-anchor="middle" font-size="60" font-weight="1000" fill="${theme.ovalInk}" stroke="#1B1C1E" stroke-width="1.8" paint-order="stroke">${numStr}</text>
      ${aliasBadge}`;
  }

  const cornerFontSize = cornerText.length >= 2 ? 17 : 22;
  const cornerSuitPip = isWild
    ? pip("star", 16.5, 40, 14)
    : `<use href="#${suitId}" x="9.5" y="32" width="14" height="14" fill="${theme.cornerInk}"/>`;
  const cornerGroup = `
    <text x="16.5" y="26" text-anchor="middle" font-size="${cornerFontSize}" font-weight="1000" fill="${theme.cornerInk}" stroke="${theme.bg}" stroke-width="2.4" paint-order="stroke">${cornerText}</text>
    <g stroke="${theme.bg}" stroke-width="2.2" paint-order="stroke">${cornerSuitPip}</g>`;

  return `<svg viewBox="0 0 120 172" preserveAspectRatio="none" aria-hidden="true">
    <rect x="0" y="0" width="120" height="172" fill="${theme.bg}"/>
    <rect x="1.25" y="1.25" width="117.5" height="169.5" rx="5" fill="none" stroke="${theme.rim}" stroke-width="2.5"/>
    <rect x="6" y="6" width="108" height="160" rx="5" fill="none" stroke="rgba(253,253,251,0.48)" stroke-width="1.5" stroke-dasharray="4 3"/>
    <ellipse cx="60" cy="86" rx="38" ry="55" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="2.2" transform="rotate(-26 60 86)"/>
    <g fill="${theme.cornerInk}">${cornerGroup}</g>
    <g fill="${theme.cornerInk}" transform="rotate(180 60 86)">${cornerGroup}</g>
    ${centerMarkup}
  </svg>`;
}

export function createCardElement(card: Card, preview: true): HTMLSpanElement;
export function createCardElement(card: Card, preview?: false): HTMLButtonElement;
export function createCardElement(card: Card, preview = false): HTMLButtonElement | HTMLSpanElement {
  ensureCardSymbolDefs();
  const element = document.createElement(preview ? "span" : "button");
  const isBluffDisguise = Boolean(card.isBluffDisguise) || card.id.startsWith("BLUFF-MASK-");
  const isUno = Boolean(card.isUno);
  element.className = preview ? "sample" : "card";
  element.classList.toggle("red-card", card.isRed);
  element.classList.toggle("clubs", card.suit === "C");
  element.classList.toggle("generated-card", Boolean(card.isGenerated));
  element.classList.toggle("wild-disguised-card", Boolean(card.wildFromRank));
  element.classList.toggle("bluff-disguise-card", isBluffDisguise);
  element.classList.toggle("uno-card", isUno);
  element.classList.toggle("uno-action-card", Boolean(card.unoAction));
  if (isUno && card.unoColor) {
    element.dataset.unoColor = card.unoColor;
  }
  if (!preview && element instanceof HTMLButtonElement) {
    element.type = "button";
    element.dataset.id = card.id;
  }

  if (isUno) {
    const colorZh = UNO_COLOR_LABEL_ZH[card.unoColor ?? "wild"];
    const ariaName = card.unoAction
      ? `${colorZh}色 UNO ${UNO_ACTION_LABEL_ZH[card.unoAction]}牌`
      : `${colorZh}色 UNO ${card.unoNumber}，对应${SUIT_SYMBOL[card.suit as Exclude<Card["suit"], "JOKER">]}${card.rank}`;
    element.setAttribute("aria-label", ariaName);
    element.innerHTML = `<span class="face uno-face">${buildUnoCardSvg(card)}${
      card.wildFromRank ? `<span class="wild-stamp" aria-hidden="true">变·原${card.wildFromRank}</span>` : ""
    }${
      !preview
        ? `<span class="trap-seal" aria-hidden="true">伏</span><span class="burn-seal" aria-hidden="true">焚</span><span class="mandatory-seal" aria-hidden="true">贴</span><span class="cut-seal" aria-hidden="true">裁</span><span class="wild-pick-seal" aria-hidden="true">变</span><span class="give-seal" aria-hidden="true">塞</span><span class="dying-seal" aria-hidden="true">濒死</span>`
        : ""
    }</span>`;

    if (!preview) {
      element.insertAdjacentHTML(
        "beforeend",
        `<span class="back"><svg viewBox="0 0 120 172"><use href="#back"/></svg><span class="fog-back-veil" aria-hidden="true"><em>?</em><small>迷雾</small></span></span>`,
      );
    }
    return element;
  }

  const imagePath = COURT_ART_MANIFEST[getCanonicalArtKey(card)];
  const isJoker = card.suit === "JOKER";
  const displayName = isJoker
    ? card.isRed
      ? "大王"
      : "小王"
    : `${SUIT_SYMBOL[card.suit]}${card.rank}`;
  const suitId = isJoker ? "star" : card.suit;
  const corner = isJoker
    ? `<text x="15" y="12" font-size="12">${[..."JOKER"].map((l) => `<tspan x="15" dy="12">${l}</tspan>`).join("")}</text>${pip("star", 15, 83, 15)}`
    : `<text x="15" y="28" font-size="${card.rank === "10" ? 21 : 29}">${card.rank}</text>${pip(suitId, 15, 43, 21)}`;

  element.setAttribute("aria-label", card.isGenerated ? `${displayName}（生成牌）` : displayName);
  element.innerHTML = `<span class="face"><svg viewBox="0 0 120 172">${corner}
    <g transform="rotate(180 60 86)">${corner}</g>${imagePath ? "" : spots(card)}</svg>
    ${imagePath ? `<span class="art">${fallbackCourtSvg(card)}</span>` : ""}${
      card.isGenerated ? `<span class="gen-stamp" aria-hidden="true">密</span>` : ""
    }${
      card.wildFromRank ? `<span class="wild-stamp" aria-hidden="true">变·原${card.wildFromRank}</span>` : ""
    }${
      !preview
        ? `<span class="trap-seal" aria-hidden="true">伏</span><span class="burn-seal" aria-hidden="true">焚</span><span class="mandatory-seal" aria-hidden="true">贴</span><span class="cut-seal" aria-hidden="true">裁</span><span class="wild-pick-seal" aria-hidden="true">变</span><span class="give-seal" aria-hidden="true">塞</span><span class="dying-seal" aria-hidden="true">濒死</span>`
        : ""
    }</span>`;

  if (!preview) {
    element.insertAdjacentHTML(
      "beforeend",
      `<span class="back"><svg viewBox="0 0 120 172"><use href="#back"/></svg><span class="fog-back-veil" aria-hidden="true"><em>?</em><small>迷雾</small></span></span>`,
    );
  }

  if (imagePath) {
    const frame = element.querySelector(".art");
    const image = new Image();
    image.alt = "";
    image.draggable = false;
    image.className = "court-art";
    image.onerror = () => image.remove();
    image.onload = () => frame?.replaceChildren(image);
    image.src = imagePath;
  }

  return element;
}

export function createPreviewCard(card: Card): HTMLSpanElement {
  return createCardElement(card, true);
}

export function applyCharacterBustImage(img: HTMLImageElement, characterId: CharacterId): void {
  const def = getCharacterDefinition(characterId);
  const preferredSrc = `${resolveAssetUrl(def.svgPath)}#bust`;
  const fallbackSrc = `${resolveAssetUrl("assets/characters/la-hire.svg")}#bust`;

  if (img.getAttribute("src") !== preferredSrc) {
    img.onerror = () => {
      img.onerror = null;
      if (img.getAttribute("src") !== fallbackSrc) {
        img.src = fallbackSrc;
      }
    };
    img.src = preferredSrc;
  }
  img.alt = `${def.cardCode} ${def.nameZh}`;
}

export const ALL_PAPER_CARDS = STANDARD_DECK;
