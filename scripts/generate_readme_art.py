#!/usr/bin/env python3
"""
Skill-Poker-Cards — Matte Pantone Layered Paper-Cut README SVG Art Generator.

Generates 100% fontTools-outlined, zero-raw-<text>, light/dark-paired SVG graphics
using the game's real 5-color Pantone palette (#F6F7F5, #FDFDFB, #294E8F, #E14E3B,
#A4C9B8, #1B1C1E) and authentic character standees from design/assets/characters/*.svg:

  1. hero.svg / hero-dark.svg / hero-en.svg / hero-en-dark.svg (1080x390)
  2. highlights.svg / highlights-dark.svg / highlights-en.svg / highlights-en-dark.svg (1080x268)
  3. cast-lineup.svg / cast-lineup-dark.svg / cast-lineup-en.svg / cast-lineup-en-dark.svg (1080x388)
  4. route-01.svg .. route-05.svg (960x64, theme-agnostic suit-rail section dividers)

Usage:
  python scripts/generate_readme_art.py
"""
from __future__ import annotations

import math
import re
from pathlib import Path
from typing import Iterable
from xml.sax.saxutils import escape

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

REPO_ROOT = Path(__file__).resolve().parent.parent
CHAR_DIR = REPO_ROOT / "design" / "assets" / "characters"
OUT_DIR = REPO_ROOT / ".github" / "assets"

FONT_CANDIDATES: dict[str, list[str]] = {
    "latin_reg": [
        r"C:\Windows\Fonts\segoeui.ttf",
        "/System/Library/Fonts/HelveticaNeue.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ],
    "latin_bold": [
        r"C:\Windows\Fonts\segoeuib.ttf",
        "/System/Library/Fonts/HelveticaNeue.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ],
    "display": [
        r"C:\Windows\Fonts\ariblk.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ],
    "cjk_reg": [
        r"C:\Windows\Fonts\msyh.ttc",
        "/System/Library/Fonts/PingFang.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    ],
    "cjk_bold": [
        r"C:\Windows\Fonts\msyhbd.ttc",
        "/System/Library/Fonts/PingFang.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    ],
}

FLOAT_RE = re.compile(r"-?\d+\.\d+")


def compact_d(d: str, digits: int = 2) -> str:
    def _fmt(m: re.Match[str]) -> str:
        s = f"{float(m.group(0)):.{digits}f}".rstrip("0").rstrip(".")
        return "0" if s == "-0" else s

    return FLOAT_RE.sub(_fmt, d)


def load_fonts() -> dict[str, TTFont]:
    loaded: dict[str, TTFont] = {}
    for key, paths in FONT_CANDIDATES.items():
        for raw in paths:
            p = Path(raw)
            if p.exists():
                loaded[key] = TTFont(str(p), fontNumber=0) if p.suffix.lower() == ".ttc" else TTFont(str(p))
                break
        if key not in loaded:
            raise FileNotFoundError(f"Font not found for '{key}': {paths}")
    return loaded


def is_cjk(ch: str) -> bool:
    cp = ord(ch)
    return cp > 0x2E7F or (0x2010 <= cp <= 0x203F and cp not in (0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D))


def pick_font(fonts: dict[str, TTFont], ch: str, bold: bool = False, display: bool = False) -> TTFont:
    if is_cjk(ch):
        return fonts["cjk_bold" if (bold or display) else "cjk_reg"]
    key = "display" if display else ("latin_bold" if bold else "latin_reg")
    font = fonts[key]
    cmap = font.getBestCmap() or {}
    if ord(ch) not in cmap:
        return fonts["cjk_bold" if (bold or display) else "cjk_reg"]
    return font


def measure_text(
    fonts: dict[str, TTFont],
    text: str,
    size: float,
    bold: bool = False,
    display: bool = False,
    tracking: float = 0.0,
) -> float:
    total = 0.0
    for i, ch in enumerate(text):
        font = pick_font(fonts, ch, bold=bold, display=display)
        cmap = font.getBestCmap() or {}
        gname = cmap.get(ord(ch))
        if not gname:
            continue
        adv, _ = font["hmtx"][gname]
        upm = font["head"].unitsPerEm
        total += (adv / upm) * size
        if i < len(text) - 1:
            total += tracking
    return total


def outline_text(
    fonts: dict[str, TTFont],
    text: str,
    x: float,
    y: float,
    size: float,
    fill: str,
    bold: bool = False,
    display: bool = False,
    tracking: float = 0.0,
    align: str = "left",
    extra_attrs: str = "",
) -> tuple[str, float]:
    width = measure_text(fonts, text, size, bold=bold, display=display, tracking=tracking)
    if align == "center":
        cur_x = x - width / 2.0
    elif align == "right":
        cur_x = x - width
    else:
        cur_x = x

    parts: list[str] = []
    for i, ch in enumerate(text):
        font = pick_font(fonts, ch, bold=bold, display=display)
        cmap = font.getBestCmap() or {}
        gname = cmap.get(ord(ch))
        if not gname:
            continue
        upm = font["head"].unitsPerEm
        scale = size / upm
        glyph_set = font.getGlyphSet()
        pen = SVGPathPen(glyph_set)
        tpen = TransformPen(pen, (scale, 0, 0, -scale, cur_x, y))
        glyph_set[gname].draw(tpen)
        d = compact_d(pen.getCommands(), 2)
        if d:
            parts.append(d)
        adv, _ = font["hmtx"][gname]
        cur_x += adv * scale
        if i < len(text) - 1:
            cur_x += tracking

    if not parts:
        return "", width
    combined = " ".join(parts)
    attrs = f" {extra_attrs.strip()}" if extra_attrs.strip() else ""
    return f'<path d="{combined}" fill="{fill}"{attrs}/>', width


def fit_text(
    fonts: dict[str, TTFont],
    text: str,
    max_width: float,
    size: float,
    min_size: float = 10.0,
    bold: bool = False,
    display: bool = False,
    tracking: float = 0.0,
) -> float:
    w = measure_text(fonts, text, size, bold=bold, display=display, tracking=tracking)
    if w <= max_width or w <= 0:
        return size
    scaled = size * (max_width / w)
    return max(min_size, round(scaled, 2))


def load_character_inner(filename: str) -> tuple[str, str]:
    """Return (bust_viewbox, inner_svg_markup) for a character SVG."""
    raw = (CHAR_DIR / filename).read_text(encoding="utf-8")
    vb_m = re.search(r'id="bust"\s+viewBox="([^"]+)"', raw)
    bust_vb = vb_m.group(1) if vb_m else "20 0 360 310"
    # Strip outer <svg>, <title>, <view>, <defs>...</defs>
    body = re.sub(r"^.*?</defs>\s*", "", raw, flags=re.S)
    body = re.sub(r"</svg>\s*$", "", body, flags=re.S).strip()
    return bust_vb, body


# Exact paper-cut suit paths from packages/client/src/paper/cards.ts
SUIT_DEFS = """
    <symbol id="S" viewBox="0 0 32 32"><path d="M16 0C13 5 1 12 1 19 1 26 10 30 14.7 22L11 31H21L17.3 22C22 30 31 26 31 19 31 12 19 5 16 0"/></symbol>
    <symbol id="H" viewBox="0 0 32 32"><path d="M16 30C13 25 1 18 1 10A8 8 0 0 1 16 6a8 8 0 0 1 15 4c0 8-12 15-15 20"/></symbol>
    <symbol id="D" viewBox="0 0 32 32"><path d="M16 0 30 16 16 32 2 16Z"/></symbol>
    <symbol id="C" viewBox="0 0 32 32"><path d="M11 31 15 22C9 32 0 26 0 19a7 7 0 0 1 11-6C4-4 28-4 21 13a7 7 0 0 1 11 6c0 7-9 13-15 3l4 9Z"/></symbol>
    <symbol id="STAR" viewBox="0 0 32 32"><path d="m16 0 4 10 10-5-5 11 7 7-11-1-5 10-5-10-11 1 7-7L2 5l10 5Z"/></symbol>
    <path id="glint" d="M0-14Q2-2 11 0 2 2 0 14-2 2-11 0-2-2 0-14"/>
"""

CHAR_STYLE_DEFS = """
    <filter id="layer" x="-30%" y="-30%" width="170%" height="175%" color-interpolation-filters="sRGB">
      <feDropShadow dx="1.8" dy="3.4" stdDeviation="2.0" flood-color="#101829" flood-opacity=".34"/>
    </filter>
    <filter id="fold" x="-30%" y="-30%" width="170%" height="175%" color-interpolation-filters="sRGB">
      <feDropShadow dx="1" dy="2" stdDeviation="1" flood-color="#101829" flood-opacity=".36"/>
    </filter>
    <filter id="die" x="-16%" y="-16%" width="136%" height="136%" color-interpolation-filters="sRGB">
      <feMorphology in="SourceAlpha" operator="dilate" radius="5"/>
      <feGaussianBlur stdDeviation=".6"/>
      <feComponentTransfer result="outline"><feFuncA type="linear" slope="2" intercept="-.42"/></feComponentTransfer>
      <feFlood flood-color="#C8CCC6"/>
      <feComposite in2="outline" operator="in"/>
      <feOffset dx="2" dy="3" result="edge"/>
      <feFlood flood-color="#FDFDFB"/>
      <feComposite in2="outline" operator="in" result="stock"/>
      <feDropShadow in="edge" dx="2" dy="5" stdDeviation="3.2" flood-color="#101829" flood-opacity=".36" result="sh"/>
      <feMerge><feMergeNode in="sh"/><feMergeNode in="stock"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="card-sh" x="-16%" y="-16%" width="136%" height="140%" color-interpolation-filters="sRGB">
      <feDropShadow dx="2" dy="4" stdDeviation="3" flood-color="#101829" flood-opacity=".26"/>
    </filter>
    <style>
      .blue{fill:#294E8F}.red{fill:#E14E3B}.mint{fill:#A4C9B8}.ink{fill:#1B1C1E}.paper{fill:#FDFDFB}
      .layer{filter:url(#layer)}.fold{filter:url(#fold)}.shade{fill:#1B1C1E;opacity:.24}
      .rim{fill:none;stroke:#FDFDFB;stroke-width:1.6;stroke-opacity:.7}
    </style>
"""


def theme_tokens(dark: bool) -> dict[str, str]:
    if not dark:
        return {
            "bg": "#F6F7F5",
            "grid": "#E2E4E0",
            "border": "#D2D6CE",
            "card": "#FDFDFB",
            "card_border": "#DCE0D8",
            "felt": "#294E8F",
            "blue": "#294E8F",
            "blue_text": "#294E8F",
            "red": "#E14E3B",
            "mint": "#A4C9B8",
            "mint_soft": "#DDECE4",
            "ink": "#1B1C1E",
            "sub": "#384152",
            "muted": "#5E6878",
            "reg": "#A2ACA3",
            "stitch": "#FDFDFB",
            "kpi_bg": "#FDFDFB",
            "kpi_shadow": "#D6DBD4",
            "pill_bg": "#EEF2F7",
            "dark_card_rim": "#294E8F",
        }
    return {
        "bg": "#0F141D",
        "grid": "#192230",
        "border": "#263347",
        "card": "#17202E",
        "card_border": "#29384F",
        "felt": "#24437A",
        "blue": "#3B6EC4",
        "blue_text": "#6FA3F7",
        "red": "#ED5E4B",
        "mint": "#7EB9A1",
        "mint_soft": "#1C2E2C",
        "ink": "#F3F5F1",
        "sub": "#CBD4E1",
        "muted": "#8E9BAE",
        "reg": "#485970",
        "stitch": "#E8EDF5",
        "kpi_bg": "#151E2C",
        "kpi_shadow": "#090D14",
        "pill_bg": "#1B2638",
        "dark_card_rim": "#5A8DE0",
    }


def drafting_backdrop(w: int, h: int, t: dict[str, str], pat_id: str) -> tuple[str, str]:
    """Return (pattern_def, backdrop_elements) for the game's 40px drafting paper grid."""
    pdef = (
        f'<pattern id="{pat_id}" width="32" height="32" patternUnits="userSpaceOnUse">'
        f'<path d="M32 0H0V32" fill="none" stroke="{t["grid"]}" stroke-width="1"/>'
        f"</pattern>"
    )
    reg = t["reg"]
    corners = [
        (20, 20),
        (w - 20, 20),
        (20, h - 20),
        (w - 20, h - 20),
    ]
    crosses = "".join(
        f'<path d="M{cx-6} {cy}H{cx+6}M{cx} {cy-6}V{cy+6}" stroke="{reg}" stroke-width="1.2" opacity=".75"/>'
        for cx, cy in corners
    )
    bg = (
        f'<rect x="1" y="1" width="{w-2}" height="{h-2}" rx="18" fill="{t["bg"]}"/>'
        f'<rect x="1" y="1" width="{w-2}" height="{h-2}" rx="18" fill="url(#{pat_id})"/>'
        f'<rect x="1" y="1" width="{w-2}" height="{h-2}" rx="18" fill="none" stroke="{t["border"]}" stroke-width="1.6"/>'
        f'<rect x="9" y="9" width="{w-18}" height="{h-18}" rx="13" fill="none" stroke="{t["border"]}" stroke-width="1" stroke-dasharray="6 6" opacity=".7"/>'
        f"{crosses}"
    )
    return pdef, bg


def build_hero(fonts: dict[str, TTFont], locale: str, dark: bool) -> str:
    W, H = 1080, 390
    t = theme_tokens(dark)
    pdef, bg = drafting_backdrop(W, H, t, f"grid-hero-{locale}-{'d' if dark else 'l'}")

    _, caesar_body = load_character_inner("caesar.svg")
    _, pallas_body = load_character_inner("s-q-pallas.svg")
    _, lahire_body = load_character_inner("la-hire.svg")

    is_zh = locale == "zh"

    # Left column copy
    ribbon_text = "PORTRAIT DE PARIS · 立体剪纸技能斗地主" if is_zh else "PORTRAIT DE PARIS · LAYERED PAPER-CUT CARD GAME"
    sub1 = (
        "14 位巴黎宫廷角色各怀双刃剑绝技 · 出牌瞬间打断反杀"
        if is_zh
        else "14 Paris-pattern court heroes · Double-edged skills & instant interrupts"
    )
    sub2 = (
        "手作剪纸牌桌 × P5 张力动效 · 强化学习 AI · 联机与大模型录播"
        if is_zh
        else "Paper-cut tabletop × P5-style VFX · RL-trained AI · Online & LLM Arena"
    )
    kpis = (
        [
            ("14", "可玩巴黎角色", t["blue_text"], t["blue"]),
            ("0–6×", "同频抢地主加倍", t["red"], t["red"]),
            ("54", "守恒规则内核", t["blue_text"], t["mint"]),
            ("62/62", "自动化测试全绿", t["ink"], t["blue"]),
        ]
        if is_zh
        else [
            ("14", "Playable Heroes", t["blue_text"], t["blue"]),
            ("0–6×", "Bid & Double", t["red"], t["red"]),
            ("54", "Card Rule Core", t["blue_text"], t["mint"]),
            ("62/62", "Tests Passing", t["ink"], t["blue"]),
        ]
    )
    foot = (
        "在线免费即玩 · 单机强化学习 AI · 6位房号联机 · 手机横屏 · 本地 MCP 大模型导播台"
        if is_zh
        else "Play Free Online · RL Local AI · 6-Char Rooms · Mobile Landscape · Local LLM MCP Studio"
    )

    parts: list[str] = []

    # 1) Top vermilion paper-cut ribbon tag (x=46, y=34)
    rib_w = 342 if is_zh else 402
    rib_p, _ = outline_text(fonts, ribbon_text, 46 + rib_w / 2, 54, 11.4, "#FDFDFB", bold=True, tracking=0.7, align="center")
    parts.append(
        f'<g transform="rotate(-1.2 210 50)" filter="url(#card-sh)">'
        f'<polygon points="46,35 {46+rib_w},33 {46+rib_w-10},49 {46+rib_w},64 46,66 54,50" fill="{t["red"]}"/>'
        f'<line x1="60" y1="39" x2="{46+rib_w-14}" y2="37.5" stroke="#FDFDFB" stroke-width="1" stroke-dasharray="4 4" opacity=".8"/>'
        f'<line x1="60" y1="61" x2="{46+rib_w-14}" y2="59.5" stroke="#FDFDFB" stroke-width="1" stroke-dasharray="4 4" opacity=".8"/>'
        f"{rib_p}</g>"
    )

    # 2) Signature tilted Paper-Cut Game Title (inspired by #home-title in home.css!)
    if is_zh:
        # "技能" in blue + "斗地主" in ink, with sage-mint offset shadow + flanking vermilion bursts
        t1 = "技能"
        t2 = "斗地主"
        sz = 54.0
        w1 = measure_text(fonts, t1, sz, bold=True, tracking=2.0)
        p1_sh, _ = outline_text(fonts, t1, 76 + 3.5, 134 + 4.5, sz, t["mint"], bold=True, tracking=2.0)
        p2_sh, _ = outline_text(fonts, t2, 76 + w1 + 4 + 3.5, 134 + 4.5, sz, t["mint"], bold=True, tracking=2.0)
        p1, _ = outline_text(fonts, t1, 76, 134, sz, t["blue_text"], bold=True, tracking=2.0)
        p2, w2 = outline_text(fonts, t2, 76 + w1 + 4, 134, sz, t["ink"], bold=True, tracking=2.0)
        title_right = 76 + w1 + 4 + w2
        slug_p, _ = outline_text(
            fonts,
            "SKILL-POKER-CARDS",
            title_right + 16,
            131,
            14.5,
            t["muted"],
            bold=True,
            tracking=1.4,
        )
        # Flanking red burst sparks (exact home.css #home-title motif)
        left_burst = f'<path d="M51 102 68 112 52 111ZM48 118 67 121 49 128ZM53 135 69 129 58 144Z" fill="{t["red"]}"/>'
        parts.append(
            f'<g transform="rotate(-1.8 220 120)">'
            f"{left_burst}{p1_sh}{p2_sh}{p1}{p2}"
            f"</g>"
            f"{slug_p}"
        )
    else:
        t1 = "SKILL"
        t2 = "POKER"
        sz = 52.0
        w1 = measure_text(fonts, t1, sz, display=True, tracking=1.0)
        p1_sh, _ = outline_text(fonts, t1, 74 + 3.5, 133 + 4.5, sz, t["mint"], display=True, tracking=1.0)
        p2_sh, _ = outline_text(fonts, t2, 74 + w1 + 12 + 3.5, 133 + 4.5, sz, t["mint"], display=True, tracking=1.0)
        p1, _ = outline_text(fonts, t1, 74, 133, sz, t["blue_text"], display=True, tracking=1.0)
        p2, w2 = outline_text(fonts, t2, 74 + w1 + 12, 133, sz, t["ink"], display=True, tracking=1.0)
        sub_tag, _ = outline_text(fonts, "CARDS", 74 + w1 + 12 + w2 + 12, 131, 18.0, t["red"], display=True, tracking=1.8)
        left_burst = f'<path d="M49 101 66 111 50 110ZM46 117 65 120 47 127ZM51 134 67 128 56 143Z" fill="{t["red"]}"/>'
        parts.append(
            f'<g transform="rotate(-1.8 240 120)">'
            f"{left_burst}{p1_sh}{p2_sh}{p1}{p2}{sub_tag}"
            f"</g>"
        )

    # 3) Punchy 2-line subtitle
    s1_sz = fit_text(fonts, sub1, 492, 15.2 if is_zh else 14.5, bold=True)
    s2_sz = fit_text(fonts, sub2, 492, 13.0 if is_zh else 12.6, bold=False)
    s1_p, _ = outline_text(fonts, sub1, 48, 178, s1_sz, t["ink"], bold=True)
    s2_p, _ = outline_text(fonts, sub2, 48, 204, s2_sz, t["sub"], bold=False)
    parts.append(s1_p + s2_p)

    # 4) 4 Paper-Cut Ticket KPI Cards (x=48..540, y=228..314)
    card_w = 114
    card_gap = 12
    for idx, (val, lbl, val_col, bar_col) in enumerate(kpis):
        cx = 48 + idx * (card_w + card_gap)
        cy = 228
        tilt = (-1.1, 0.8, -0.7, 1.0)[idx]
        val_sz = fit_text(fonts, val, card_w - 18, 25.0, bold=True)
        lbl_sz = fit_text(fonts, lbl, card_w - 14, 11.2 if is_zh else 10.6, bold=True)
        vp, _ = outline_text(fonts, val, cx + card_w / 2, cy + 44, val_sz, val_col, bold=True, align="center")
        lp, _ = outline_text(fonts, lbl, cx + card_w / 2, cy + 68, lbl_sz, t["muted"], bold=True, align="center")
        parts.append(
            f'<g transform="rotate({tilt} {cx + card_w/2} {cy + 42})" filter="url(#card-sh)">'
            f'<rect x="{cx}" y="{cy}" width="{card_w}" height="82" rx="8" fill="{t["kpi_bg"]}" stroke="{t["card_border"]}" stroke-width="1.3"/>'
            f'<rect x="{cx+8}" y="{cy+7}" width="{card_w-16}" height="5" rx="2.5" fill="{bar_col}"/>'
            f'<line x1="{cx+10}" y1="{cy+52}" x2="{cx+card_w-10}" y2="{cy+52}" stroke="{t["grid"]}" stroke-width="1.2" stroke-dasharray="3 3"/>'
            f"{vp}{lp}</g>"
        )

    # 5) Bottom evergreen footer line (x=48..545, y=354)
    ft_sz = fit_text(fonts, foot, 492, 11.2, bold=True)
    ft_p, _ = outline_text(fonts, foot, 66, 355, ft_sz, t["muted"], bold=True)
    parts.append(
        f'<line x1="48" y1="332" x2="544" y2="332" stroke="{t["border"]}" stroke-width="1.2" stroke-dasharray="4 4"/>'
        f'<use href="#D" x="48" y="344" width="12" height="12" fill="{t["red"]}"/>'
        f"{ft_p}"
    )

    # 6) RIGHT PAPER-CUT THEATRE STAGE (x=554..1052, y=18..372)
    # Direct homage to .home-art in packages/client/index.html!
    k_rank, _ = outline_text(fonts, "K", 123, 152, 38, "#E14E3B", display=True)
    q_rank, _ = outline_text(fonts, "Q", 482, 152, 38, "#294E8F", display=True)
    seal_num, _ = outline_text(fonts, "14", 54, 52, 27, "#FDFDFB", display=True, align="center")
    seal_sub, _ = outline_text(fonts, "角色" if is_zh else "HEROES", 54, 70, 11.5 if is_zh else 9.8, "#FDFDFB", bold=True, align="center")

    stage_svg = f"""
    <g transform="translate(556, -2) scale(0.735)">
      <!-- Jagged Sage Mint Paper Starburst Backing -->
      <path fill="{t['mint']}" filter="url(#card-sh)" d="M47 388 91 144 185 181 255 32 338 99 450 45 472 155 594 113 546 417 283 476Z"/>
      <path fill="none" stroke="{t['stitch']}" stroke-width="2.4" stroke-dasharray="9 7" opacity=".88" d="M60 381 99 160 190 197 259 49 337 112 442 61 464 170 580 130 536 405"/>

      <!-- Left Tilted Playing Card (♦K) -->
      <g transform="rotate(-18 253 409)" filter="url(#layer)">
        <rect x="98" y="103" width="227" height="318" rx="13" fill="#FDFDFB"/>
        <rect x="108" y="113" width="207" height="298" rx="7" fill="none" stroke="#E14E3B" stroke-width="3.2"/>
        {k_rank}
        <use href="#D" x="121" y="160" width="34" height="34" fill="#E14E3B"/>
      </g>

      <!-- Right Tilted Playing Card (♠Q) -->
      <g transform="rotate(18 387 409)" filter="url(#layer)">
        <rect x="315" y="103" width="227" height="318" rx="13" fill="#FDFDFB"/>
        <rect x="325" y="113" width="207" height="298" rx="7" fill="none" stroke="#294E8F" stroke-width="3.2"/>
        {q_rank}
        <use href="#S" x="482" y="160" width="34" height="34" fill="#294E8F"/>
      </g>

      <!-- Floating Paper-Cut Suit Emblems & Speed Bursts -->
      <use href="#H" x="112" y="40" width="48" height="48" fill="#E14E3B" transform="rotate(-16 136 64)" filter="url(#layer)"/>
      <use href="#C" x="492" y="34" width="46" height="46" fill="{t['blue']}" transform="rotate(19 515 57)" filter="url(#layer)"/>
      <use href="#D" x="578" y="314" width="42" height="48" fill="#E14E3B" transform="rotate(13 599 338)" filter="url(#layer)"/>
      <use href="#S" x="14" y="294" width="46" height="46" fill="{t['blue']}" transform="rotate(-21 37 317)" filter="url(#layer)"/>
      <path fill="#E14E3B" d="M44 230 7 216 15 205ZM39 245 4 249 4 237ZM589 235 624 207 633 220ZM594 250 633 244 630 257Z"/>
      <use href="#glint" x="196" y="34" fill="{t['blue']}"/>
      <use href="#glint" x="580" y="96" fill="#E14E3B"/>

      <!-- Royal Blue Stitched Oval Podium (#stand) -->
      <g transform="translate(34, 376) scale(1.73, 1.56)" filter="url(#card-sh)">
        <path fill="#294E8F" d="M5 37Q20 5 164 6T325 37V48Q318 75 164 75T5 49Z"/>
        <path fill="#1B1C1E" opacity=".25" d="M5 37Q20 5 164 6T325 37V48Q318 75 164 75T5 49Z"/>
        <ellipse cx="165" cy="36" rx="160" ry="30" fill="#FDFDFB"/>
        <ellipse cx="165" cy="35" rx="149" ry="24" fill="#294E8F"/>
        <ellipse cx="165" cy="35" rx="135" ry="19" fill="none" stroke="#FDFDFB" stroke-width="1.6" stroke-dasharray="6 5"/>
      </g>

      <!-- Real Game Paper-Cut Standee 1: ♦K Caesar (Left) -->
      <g transform="translate(48, 126) rotate(-6 115 320)" filter="url(#die)">
        <svg x="0" y="0" width="225" height="338" viewBox="0 0 400 600">{caesar_body}</svg>
      </g>

      <!-- Real Game Paper-Cut Standee 2: ♠Q Pallas (Right) -->
      <g transform="translate(366, 128) rotate(5 112 320)" filter="url(#die)">
        <svg x="0" y="0" width="225" height="338" viewBox="0 0 400 600">{pallas_body}</svg>
      </g>

      <!-- Real Game Paper-Cut Standee 3: ♥J La Hire (Center Front) -->
      <g transform="translate(178, 88) rotate(2 142 360)" filter="url(#die)">
        <svg x="0" y="0" width="284" height="426" viewBox="0 0 400 600">{lahire_body}</svg>
      </g>

      <!-- Paper-Cut Poker Chip Stack (Bottom Left of Podium) -->
      <g transform="translate(18, 392) scale(0.95)" filter="url(#layer)">
        <g transform="translate(0, 36) scale(.62 .40)">
          <circle cx="50" cy="54" r="47" fill="#1B1C1E" opacity=".32"/>
          <circle cx="50" cy="48" r="47" fill="#294E8F"/>
          <circle cx="50" cy="48" r="40" fill="none" stroke="#FDFDFB" stroke-width="11" stroke-dasharray="10 11"/>
          <circle cx="50" cy="32" r="47" fill="#A4C9B8"/>
          <circle cx="50" cy="32" r="40" fill="none" stroke="#FDFDFB" stroke-width="11" stroke-dasharray="10 11"/>
          <circle cx="50" cy="16" r="47" fill="#E14E3B"/>
          <circle cx="50" cy="16" r="40" fill="none" stroke="#FDFDFB" stroke-width="11" stroke-dasharray="10 11"/>
          <circle cx="50" cy="16" r="30" fill="#FDFDFB"/>
          <use href="#D" x="34" y="0" width="32" height="32" fill="#E14E3B"/>
        </g>
        <g transform="translate(48, 44) scale(.56 .40)">
          <circle cx="50" cy="54" r="47" fill="#1B1C1E" opacity=".32"/>
          <circle cx="50" cy="48" r="47" fill="#E14E3B"/>
          <circle cx="50" cy="48" r="40" fill="none" stroke="#FDFDFB" stroke-width="11" stroke-dasharray="10 11"/>
          <circle cx="50" cy="32" r="47" fill="#294E8F"/>
          <circle cx="50" cy="32" r="40" fill="none" stroke="#FDFDFB" stroke-width="11" stroke-dasharray="10 11"/>
          <circle cx="50" cy="32" r="30" fill="#FDFDFB"/>
          <use href="#S" x="34" y="16" width="32" height="32" fill="#294E8F"/>
        </g>
      </g>

      <!-- Red Serrated Wax Seal (Top Right: 14 Heroes) -->
      <g transform="translate(526, 128) rotate(8 54 52) scale(1.02)" filter="url(#layer)">
        <path fill="#E14E3B" d="M28 62 4 116 29 108 44 122 55 72 70 121 85 107 103 114 78 61Z"/>
        <path fill="#FDFDFB" d="M28 88 17 108 22 106 32 88ZM83 90 91 107 95 108 86 89Z"/>
        <path fill="#E14E3B" d="M54 3 64 12 78 9 83 22 96 25 95 38 105 48 97 59 101 72 88 79 86 91 73 91 64 102 53 96 41 102 33 92 20 91 18 78 6 71 10 58 3 47 13 37 12 24 25 21 31 9 44 13Z"/>
        <circle cx="54" cy="52" r="37" fill="#E14E3B" stroke="#FDFDFB" stroke-width="2.2"/>
        <circle cx="54" cy="52" r="31" fill="none" stroke="#FDFDFB" stroke-width="1.6" stroke-dasharray="2.5 4"/>
        {seal_num}
        {seal_sub}
      </g>
    </g>
    """

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">\n'
        f"  <defs>{pdef}{SUIT_DEFS}{CHAR_STYLE_DEFS}</defs>\n"
        f"  {bg}\n"
        f"  {''.join(parts)}\n"
        f"  {stage_svg}\n"
        f"</svg>\n"
    )


def build_highlights(fonts: dict[str, TTFont], locale: str, dark: bool) -> str:
    """4 angled paper-cut feature cards explaining why the game is so fun."""
    W, H = 1080, 268
    t = theme_tokens(dark)
    is_zh = locale == "zh"
    pdef, bg = drafting_backdrop(W, H, t, f"grid-hl-{locale}-{'d' if dark else 'l'}")

    # 4 custom paper-cut icon snippets (viewBox 0 0 64 64)
    icon_ink = "#1B1C1E" if not dark else "#D8E2F0"
    icons = [
        # 1. Card-cut / Scissors + Split Card (Caesar Interrupt)
        f"""<g>
          <rect x="7" y="10" width="22" height="34" rx="4" transform="rotate(-11 18 27)" fill="#FDFDFB" stroke="#294E8F" stroke-width="2.2"/>
          <rect x="33" y="14" width="22" height="34" rx="4" transform="rotate(12 44 31)" fill="#FDFDFB" stroke="#E14E3B" stroke-width="2.2"/>
          <use href="#D" x="38" y="24" width="12" height="12" fill="#E14E3B" transform="rotate(12 44 31)"/>
          <line x1="25" y1="7" x2="39" y2="55" stroke="#E14E3B" stroke-width="2.6" stroke-dasharray="5 3"/>
          <circle cx="24" cy="49" r="5" fill="none" stroke="{icon_ink}" stroke-width="2.4"/>
          <circle cx="38" cy="49" r="5" fill="none" stroke="{icon_ink}" stroke-width="2.4"/>
        </g>""",
        # 2. 6x Bidding Seal + Crown
        """<g>
          <path fill="#294E8F" d="M8 24 22 30 26 14 38 29 48 16 56 26 51 50H13Z"/>
          <path fill="#E14E3B" d="M10 21 24 34 32 13 40 34 54 21 49 48H15Z"/>
          <path fill="#A4C9B8" d="M14 44H50L48 54H16Z"/>
          <circle cx="32" cy="12" r="4.5" fill="#FDFDFB" stroke="#E14E3B" stroke-width="1.8"/>
          <use href="#D" x="26" y="27" width="12" height="12" fill="#FDFDFB"/>
        </g>""",
        # 3. Jester Cap (Bluff & Double-Edged Chaos)
        """<g>
          <path fill="#E14E3B" d="M18 46Q4 15 31 12 44 13 48 44Z"/>
          <path fill="#A4C9B8" d="M7 29Q17 20 19 49H46Q45 21 58 29 48 8 32 40 20 10 7 29Z"/>
          <path fill="#294E8F" d="M16 45 49 43 48 54 19 55Z"/>
          <circle cx="8" cy="30" r="4.2" fill="#FDFDFB" stroke="#294E8F" stroke-width="1.6"/>
          <circle cx="31" cy="11" r="4.5" fill="#FDFDFB" stroke="#E14E3B" stroke-width="1.6"/>
          <circle cx="56" cy="30" r="4.2" fill="#FDFDFB" stroke="#294E8F" stroke-width="1.6"/>
        </g>""",
        # 4. Paper-Cut Fan + Starburst (RL AI + Online + MCP Studio)
        """<g>
          <rect x="14" y="14" width="24" height="36" rx="4" transform="rotate(-18 26 32)" fill="#A4C9B8" stroke="#294E8F" stroke-width="1.8"/>
          <rect x="22" y="10" width="24" height="38" rx="4" transform="rotate(-2 34 29)" fill="#294E8F"/>
          <rect x="28" y="13" width="24" height="36" rx="4" transform="rotate(14 40 31)" fill="#FDFDFB" stroke="#E14E3B" stroke-width="2"/>
          <use href="#H" x="34" y="23" width="13" height="13" fill="#E14E3B" transform="rotate(14 40 31)"/>
          <use href="#glint" x="52" y="14" fill="#E14E3B" transform="scale(0.65) translate(28, 8)"/>
        </g>""",
    ]

    cards = (
        [
            ("01 · 技能博弈", "双刃剑绝技 · 随时反杀", "每轮随机 3 选 1 登场，凯撒 10 秒", "剪牌、奥吉尔逆转大小、黑王明牌诈唬", t["red"], "♦"),
            ("02 · 心理拉满", "同频 0–6× 抢地主 × 加倍", "三人同时亮分不拼手速，平票连抢倍率", "叠乘，余牌逐张结算筹码，把把能翻盘", t["blue"], "♠"),
            ("03 · 视听手作", "立体剪纸 × P5 张力动效", "5 色 Pantone 剪纸叠影、炸弹震桌、", "飞机破空，配纯实录乐器与纸张拟音", t["mint"], "♥"),
            ("04 · 怎么玩都爽", "强化学习 AI · 联机 · 录播", "自带专属角色策略 AI、6 位房号秒联机", "横屏适配，更有本地大模型 MCP 导播台", t["blue"], "♣"),
        ]
        if is_zh
        else [
            ("01 · SKILL DUELS", "Double-Edged Hero Powers", "3-pick-1 hero draft every round: Caesar", "slices table cards, Ogier flips ranks!", t["red"], "♦"),
            ("02 · HIGH STAKES", "0–6× Simultaneous Bidding", "No click-speed cheese: tie runoffs stack", "multipliers & every remaining card counts", t["blue"], "♠"),
            ("03 · TACTILE ART", "Paper-Cut × P5-Style VFX", "5-color matte Pantone cutouts, bomb table", "shake, jet flybys & acoustic foley audio", t["mint"], "♥"),
            ("04 · EVERY MODE", "RL AI · Online · LLM Arena", "Per-hero trained AI, 6-char rooms, mobile", "landscape & zero-API-key MCP video studio", t["blue"], "♣"),
        ]
    )

    suit_map = {"♠": "S", "♥": "H", "♦": "D", "♣": "C"}
    items: list[str] = []

    # Subtle Royal Blue felt strip running behind the 4 cards
    items.append(
        f'<rect x="26" y="114" width="{W-52}" height="52" rx="14" fill="{t["felt"]}" opacity="{0.92 if not dark else 0.72}"/>'
        f'<rect x="34" y="122" width="{W-68}" height="36" rx="10" fill="none" stroke="{t["mint"]}" stroke-width="1.6" stroke-dasharray="6 5" opacity=".75"/>'
    )

    cw = 236
    gap = 20
    start_x = (W - (4 * cw + 3 * gap)) / 2
    tilts = (-1.2, 0.8, -0.8, 1.1)

    for i, (tag, title, line1, line2, accent, suit_ch) in enumerate(cards):
        cx = start_x + i * (cw + gap)
        cy = 28
        ch = 212
        tag_col = t["red"] if accent == t["red"] else t["blue_text"]
        tag_p, _ = outline_text(fonts, tag, cx + 18, cy + 31, 10.6, tag_col, bold=True, tracking=0.5)
        t_sz = fit_text(fonts, title, cw - 34, 15.8 if is_zh else 14.4, bold=True)
        title_p, _ = outline_text(fonts, title, cx + 18, cy + 126, t_sz, t["ink"], bold=True)
        l1_sz = fit_text(fonts, line1, cw - 34, 11.4 if is_zh else 10.8)
        l2_sz = fit_text(fonts, line2, cw - 34, 11.4 if is_zh else 10.8)
        l1_p, _ = outline_text(fonts, line1, cx + 18, cy + 156, l1_sz, t["sub"])
        l2_p, _ = outline_text(fonts, line2, cx + 18, cy + 178, l2_sz, t["sub"])
        sid = suit_map[suit_ch]
        suit_col = t["red"] if suit_ch in ("♥", "♦") else t["blue_text"]

        items.append(
            f'<g transform="rotate({tilts[i]} {cx+cw/2} {cy+ch/2})" filter="url(#card-sh)">'
            f'<rect x="{cx}" y="{cy}" width="{cw}" height="{ch}" rx="12" fill="{t["card"]}" stroke="{t["card_border"]}" stroke-width="1.4"/>'
            f'<rect x="{cx+8}" y="{cy+8}" width="{cw-16}" height="{ch-16}" rx="8" fill="none" stroke="{accent}" stroke-width="1.3" stroke-dasharray="4 4" opacity=".65"/>'
            f'<use href="#{sid}" x="{cx+cw-36}" y="{cy+16}" width="18" height="18" fill="{suit_col}"/>'
            f"{tag_p}"
            f'<g transform="translate({cx+16}, {cy+42})">{icons[i]}</g>'
            f"{title_p}{l1_p}{l2_p}"
            f"</g>"
        )

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">\n'
        f"  <defs>{pdef}{SUIT_DEFS}{CHAR_STYLE_DEFS}</defs>\n"
        f"  {bg}\n"
        f"  {''.join(items)}\n"
        f"</svg>\n"
    )


CAST_HEROES = [
    # Row 1: 4 Kings + 3 Queens
    ("s-k-david.svg", "S", "K", "大卫", "DAVID", "竖琴跳音", "Harp Leap", "blue"),
    ("h-k-charles.svg", "H", "K", "查理", "CHARLES", "律法雕刻", "Royal Decree", "red"),
    ("caesar.svg", "D", "K", "凯撒", "CAESAR", "分而治之", "Divide & Cut", "red"),
    ("c-k-alexandre.svg", "C", "K", "亚历山大", "ALEXANDRE", "圣数斩墩", "Sacred Clear", "blue"),
    ("s-q-pallas.svg", "S", "Q", "帕拉斯", "PALLAS", "智计伏兵", "Trap Ambush", "blue"),
    ("h-q-judith.svg", "H", "Q", "朱迪斯", "JUDITH", "带刺蔷薇", "Thorny Rose", "red"),
    ("d-q-rachel.svg", "D", "Q", "拉结", "RACHEL", "剪纸拼贴", "Paper Draft", "red"),
    # Row 2: 1 Queen + 4 Jacks + 2 Jokers
    ("c-q-argine.svg", "C", "Q", "阿金尼", "ARGINE", "密文重铸", "Cipher Forge", "blue"),
    ("s-j-ogier.svg", "S", "J", "奥吉尔", "OGIER", "逆转革命", "Revolution", "blue"),
    ("la-hire.svg", "H", "J", "拉海尔", "LA HIRE", "狂热冲锋", "Double Beat", "red"),
    ("d-j-hector.svg", "D", "J", "赫克托", "HECTOR", "焚稿升阶", "Burn & Boost", "red"),
    ("c-j-lancelot.svg", "C", "J", "兰斯洛特", "LANCELOT", "纹章同色", "Suit Lock", "blue"),
    ("joker-red.svg", "STAR", "大", "红王", "RED JOKER", "百变小丑", "Wild Morph", "red"),
    ("joker-black.svg", "STAR", "小", "黑王", "BLK JOKER", "明牌诈唬", "Open Bluff", "ink"),
]


def build_cast_lineup(fonts: dict[str, TTFont], locale: str, dark: bool) -> str:
    """All-14 Paris-Pattern Heroes collector card gallery embedding the real character SVGs."""
    W, H = 1080, 392
    t = theme_tokens(dark)
    is_zh = locale == "zh"
    pdef, bg = drafting_backdrop(W, H, t, f"grid-cast-{locale}-{'d' if dark else 'l'}")

    header = (
        "PORTRAIT DE PARIS · 全员 14 位巴黎正典角色全实装"
        if is_zh
        else "PORTRAIT DE PARIS · ALL 14 PLAYABLE COURT HEROES"
    )
    rib_w = 430 if is_zh else 450
    hp, _ = outline_text(fonts, header, W / 2, 39, 12.6, "#FDFDFB", bold=True, tracking=0.8, align="center")
    header_svg = (
        f'<g filter="url(#card-sh)">'
        f'<polygon points="{W/2-rib_w/2},21 {W/2+rib_w/2},21 {W/2+rib_w/2-12},34 {W/2+rib_w/2},47 {W/2-rib_w/2},47 {W/2-rib_w/2+12},34" fill="{t["felt"]}"/>'
        f'<line x1="{W/2-rib_w/2+18}" y1="25" x2="{W/2+rib_w/2-18}" y2="25" stroke="#FDFDFB" stroke-width="1" stroke-dasharray="4 4" opacity=".75"/>'
        f'<line x1="{W/2-rib_w/2+18}" y1="43" x2="{W/2+rib_w/2-18}" y2="43" stroke="#FDFDFB" stroke-width="1" stroke-dasharray="4 4" opacity=".75"/>'
        f"{hp}</g>"
    )

    cw, ch = 136, 152
    gx, gy = 13, 14
    sx = (W - (7 * cw + 6 * gx)) / 2
    sy = 60

    cards_svg: list[str] = []
    for idx, (fname, suit_sym, rank_ch, name_zh, name_en, skill_zh, skill_en, col_kind) in enumerate(CAST_HEROES):
        row = idx // 7
        col = idx % 7
        cx = sx + col * (cw + gx)
        cy = sy + row * (ch + gy)
        bust_vb, inner = load_character_inner(fname)

        accent = t["red"] if col_kind == "red" else (t["blue_text"] if col_kind == "blue" else t["ink"])
        badge_bg = "#E14E3B" if col_kind == "red" else ("#294E8F" if col_kind == "blue" else ("#1B1C1E" if not dark else "#33445C"))
        portrait_bg = "#F1F5F3" if not dark else "#212D40"

        rank_disp = rank_ch if is_zh else ("R" if rank_ch == "大" else ("B" if rank_ch == "小" else rank_ch))
        rp, _ = outline_text(fonts, rank_disp, cx + 15, cy + 23, 13.5, accent, bold=True, align="center")

        name_txt = name_zh if is_zh else name_en
        skill_txt = skill_zh if is_zh else skill_en
        n_sz = fit_text(fonts, name_txt, cw - 16, 13.5 if is_zh else 11.4, bold=True)
        s_sz = fit_text(fonts, skill_txt, cw - 20, 10.2 if is_zh else 9.6, bold=True)
        np, _ = outline_text(fonts, name_txt, cx + cw / 2, cy + 123, n_sz, t["ink"], bold=True, align="center")
        sp, _ = outline_text(fonts, skill_txt, cx + cw / 2, cy + 141, s_sz, "#FDFDFB", bold=True, align="center")

        clip_id = f"clip-c-{idx}-{locale}-{'d' if dark else 'l'}"
        cards_svg.append(
            f'<g filter="url(#card-sh)">'
            f'<rect x="{cx}" y="{cy}" width="{cw}" height="{ch}" rx="9" fill="{t["card"]}" stroke="{t["card_border"]}" stroke-width="1.3"/>'
            # Inner portrait stage
            f'<rect x="{cx+8}" y="{cy+8}" width="{cw-16}" height="96" rx="6" fill="{portrait_bg}"/>'
            f'<clipPath id="{clip_id}"><rect x="{cx+8}" y="{cy+8}" width="{cw-16}" height="96" rx="6"/></clipPath>'
            f'<g clip-path="url(#{clip_id})">'
            f'<svg x="{cx+12}" y="{cy+10}" width="{cw-24}" height="94" viewBox="{bust_vb}" preserveAspectRatio="xMidYMid meet">{inner}</svg>'
            f"</g>"
            # Corner rank & suit pip
            f"{rp}"
            f'<use href="#{suit_sym}" x="{cx+9.5}" y="{cy+27}" width="11" height="11" fill="{accent}"/>'
            # Name & Skill ribbon pill
            f"{np}"
            f'<rect x="{cx+12}" y="{cy+129}" width="{cw-24}" height="17" rx="4" fill="{badge_bg}"/>'
            f"{sp}"
            f"</g>"
        )

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">\n'
        f"  <defs>{pdef}{SUIT_DEFS}{CHAR_STYLE_DEFS}</defs>\n"
        f"  {bg}\n"
        f"  {header_svg}\n"
        f"  {''.join(cards_svg)}\n"
        f"</svg>\n"
    )


ROUTE_STATIONS = [
    ("01", "WHY IT'S FUN", "S"),
    ("02", "14 PARIS HEROES", "H"),
    ("03", "PLAY & QUICK START", "D"),
    ("04", "ONLINE & AI STUDIO", "C"),
    ("05", "TECH & REPOSITORY", "STAR"),
]


def build_route(fonts: dict[str, TTFont], active_idx: int) -> str:
    """Theme-agnostic Paper-Cut Suit-Rail section divider (960x64, transparent bg)."""
    W, H = 960, 64
    blue = "#3A75D4"      # High contrast on both #FFFFFF and #0D1117
    red = "#E14E3B"       # Vermilion active badge
    mint = "#74B49B"      # Sage paper accent
    muted = "#8B949E"     # Theme-agnostic neutral slate

    num_str, label, _ = ROUTE_STATIONS[active_idx]
    xs = [106, 308, 510, 712, 914]
    y_rail = 42

    parts: list[str] = []

    # Left bold outlined numeral (01..05)
    num_p, _ = outline_text(fonts, num_str, 4, 51, 30.0, blue, display=True)
    parts.append(num_p)

    # Rail segments between x=64 and stations
    # Lead-in line from 64 to xs[0]-15
    parts.append(f'<line x1="64" y1="{y_rail}" x2="{xs[0]-16}" y2="{y_rail}" stroke="{blue}" stroke-width="2.2"/>')

    for i in range(len(xs) - 1):
        x1 = xs[i] + (16 if i == active_idx else 11)
        x2 = xs[i + 1] - (16 if i + 1 == active_idx else 11)
        if i < active_idx:
            parts.append(f'<line x1="{x1}" y1="{y_rail}" x2="{x2}" y2="{y_rail}" stroke="{blue}" stroke-width="2.2"/>')
            parts.append(f'<line x1="{x1+4}" y1="{y_rail}" x2="{x2-4}" y2="{y_rail}" stroke="{mint}" stroke-width="1" stroke-dasharray="4 6" opacity=".85"/>')
        else:
            parts.append(f'<line x1="{x1}" y1="{y_rail}" x2="{x2}" y2="{y_rail}" stroke="{muted}" stroke-width="1.4" stroke-dasharray="4 5" opacity=".75"/>')

    # Station suit nodes
    for i, (_, _, suit_id) in enumerate(ROUTE_STATIONS):
        sx = xs[i]
        if i == active_idx:
            # Tilted paper-cut diamond card backing + red suit
            parts.append(
                f'<polygon points="{sx},{y_rail-14} {sx+14},{y_rail} {sx},{y_rail+14} {sx-14},{y_rail}" fill="{red}" opacity=".16" stroke="{red}" stroke-width="2"/>'
                f'<use href="#{suit_id}" x="{sx-7}" y="{y_rail-7}" width="14" height="14" fill="{red}"/>'
            )
        elif i < active_idx:
            parts.append(
                f'<circle cx="{sx}" cy="{y_rail}" r="9" fill="{blue}" opacity=".15"/>'
                f'<use href="#{suit_id}" x="{sx-5.5}" y="{y_rail-5.5}" width="11" height="11" fill="{blue}"/>'
            )
        else:
            parts.append(
                f'<use href="#{suit_id}" x="{sx-5}" y="{y_rail-5}" width="10" height="10" fill="{muted}" opacity=".68"/>'
            )

    # Active station Vermilion paper-cut ribbon label centered over xs[active_idx]
    lbl_w = measure_text(fonts, label, 10.2, bold=True, tracking=1.3)
    pill_w = lbl_w + 26
    ax = xs[active_idx]
    px = max(64.0, min(W - 14.0 - pill_w, ax - pill_w / 2))
    lp, _ = outline_text(fonts, label, px + pill_w / 2, 16.5, 10.2, "#FDFDFB", bold=True, tracking=1.3, align="center")
    parts.append(
        f'<polygon points="{px},4 {px+pill_w},4 {px+pill_w-6},13 {px+pill_w},22 {px},22 {px+6},13" fill="{red}"/>'
        f"{lp}"
    )

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">\n'
        f"  <defs>{SUIT_DEFS}</defs>\n"
        f"  {''.join(parts)}\n"
        f"</svg>\n"
    )


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    fonts = load_fonts()

    outputs: list[tuple[str, str]] = [
        ("hero.svg", build_hero(fonts, "zh", False)),
        ("hero-dark.svg", build_hero(fonts, "zh", True)),
        ("hero-en.svg", build_hero(fonts, "en", False)),
        ("hero-en-dark.svg", build_hero(fonts, "en", True)),
        ("highlights.svg", build_highlights(fonts, "zh", False)),
        ("highlights-dark.svg", build_highlights(fonts, "zh", True)),
        ("highlights-en.svg", build_highlights(fonts, "en", False)),
        ("highlights-en-dark.svg", build_highlights(fonts, "en", True)),
        ("cast-lineup.svg", build_cast_lineup(fonts, "zh", False)),
        ("cast-lineup-dark.svg", build_cast_lineup(fonts, "zh", True)),
        ("cast-lineup-en.svg", build_cast_lineup(fonts, "en", False)),
        ("cast-lineup-en-dark.svg", build_cast_lineup(fonts, "en", True)),
    ]
    for i in range(len(ROUTE_STATIONS)):
        outputs.append((f"route-0{i+1}.svg", build_route(fonts, i)))

    for name, content in outputs:
        assert "<text" not in content, f"Raw <text> detected in {name}!"
        p = OUT_DIR / name
        p.write_text(content, encoding="utf-8")
        print(f"Wrote {p.relative_to(REPO_ROOT)} ({len(content.encode('utf-8'))/1024:.1f} KB)")


if __name__ == "__main__":
    main()
