import {
  STANDARD_DECK,
  SUIT_SYMBOL,
  getCharacterDefinition,
  type Card,
  type CharacterId,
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

export function createCardElement(card: Card, preview: true): HTMLSpanElement;
export function createCardElement(card: Card, preview?: false): HTMLButtonElement;
export function createCardElement(card: Card, preview = false): HTMLButtonElement | HTMLSpanElement {
  ensureCardSymbolDefs();
  const element = document.createElement(preview ? "span" : "button");
  const isBluffMask = card.id.startsWith("BLUFF-MASK-");
  element.className = preview ? "sample" : "card";
  element.classList.toggle("red-card", card.isRed && !isBluffMask);
  element.classList.toggle("clubs", card.suit === "C" && !isBluffMask);
  element.classList.toggle("generated-card", Boolean(card.isGenerated));
  element.classList.toggle("wild-disguised-card", Boolean(card.wildFromRank));
  element.classList.toggle("bluff-mask-card", isBluffMask);
  if (!preview && element instanceof HTMLButtonElement) {
    element.type = "button";
    element.dataset.id = card.id;
  }

  if (isBluffMask) {
    element.setAttribute("aria-label", "扣置暗牌");
    element.innerHTML = `<span class="face"><svg viewBox="0 0 120 172"><use href="#back"/></svg><span class="bluff-stamp" aria-hidden="true">暗</span></span>${
      !preview ? `<span class="back"><svg viewBox="0 0 120 172"><use href="#back"/></svg></span>` : ""
    }`;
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
        ? `<span class="trap-seal" aria-hidden="true">伏</span><span class="burn-seal" aria-hidden="true">焚</span><span class="mandatory-seal" aria-hidden="true">贴</span>`
        : ""
    }</span>`;

  if (!preview) {
    element.insertAdjacentHTML(
      "beforeend",
      `<span class="back"><svg viewBox="0 0 120 172"><use href="#back"/></svg></span>`,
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
