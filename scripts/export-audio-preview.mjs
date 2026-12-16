import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CLIENT_DIR = path.join(ROOT, "packages", "client");
const OUT_DIR = path.join(ROOT, "audio-preview");
const SAMPLE_RATE = 44100;
const PORT = 5197;

const require = createRequire(import.meta.url);
const playwrightPath = path.join(ROOT, "video", "node_modules", "playwright-core");
const { chromium } = require(playwrightPath);

/**
 * Complete catalog of every in-game sound cue synthesized or mixed by PaperSoundEngine.
 */
const SOUND_CATALOG = [
  // 01_cards_and_ui
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "01_card_hover_悬停划牌.wav", title: "悬停划牌", note: "鼠标划过手牌", durationSec: 0.6, kind: "play", name: "card_hover", options: { seat: "player" } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "02_card_select_选牌抬起.wav", title: "选牌抬起（第1张）", note: "单张选牌抬起", durationSec: 0.7, kind: "play", name: "card_select", options: { seat: "player", selectedCount: 1 } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "03_card_select_combo_连选抬牌.wav", title: "连选抬牌（第5张高音）", note: "连选五声音阶抬升", durationSec: 0.7, kind: "play", name: "card_select", options: { seat: "player", selectedCount: 5 } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "04_card_deselect_取消选牌.wav", title: "取消选牌", note: "放下已选中的牌", durationSec: 0.7, kind: "play", name: "card_deselect", options: { seat: "player", selectedCount: 2 } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "05_deal_发牌连响.wav", title: "发牌连响", note: "开局连续发牌", durationSec: 1.5, kind: "play", name: "deal", options: { seat: "player", cardCount: 10 } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "06_card_play_single_出单张.wav", title: "出单张（纸张实录）", note: "自由领出/跟出 1 张", durationSec: 0.9, kind: "play", name: "card_play", options: { seat: "player", comboKind: "single", cardCount: 1, coversTableCard: false } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "07_card_play_pair_出对子.wav", title: "出对子（纸张实录）", note: "打出 2 张对子", durationSec: 0.9, kind: "play", name: "card_play", options: { seat: "player", comboKind: "pair", cardCount: 2, coversTableCard: false } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "08_card_play_triple_出三张或四张.wav", title: "出三张/三带一（纸张实录）", note: "3~4 张压牌", durationSec: 1.0, kind: "play", name: "card_play", options: { seat: "player", comboKind: "triple_single", cardCount: 4, coversTableCard: true } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "09_card_play_multi_出多张组合.wav", title: "出多张组合（纸张实录）", note: "5 张及以上组合牌", durationSec: 1.1, kind: "play", name: "card_play", options: { seat: "player", comboKind: "triple_pair", cardCount: 5, coversTableCard: true } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "10_paper_cover_压牌纸声.wav", title: "压牌纸声", note: "盖过桌面旧牌的脆响", durationSec: 0.8, kind: "play", name: "paper_cover", options: { seat: "center" } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "11_pass_过牌.wav", title: "过牌（PASS）", note: "点击不要/过牌", durationSec: 0.9, kind: "play", name: "pass", options: { seat: "center" } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "12_slam_拍桌重落.wav", title: "拍桌重落（SLAM）", note: "重落牌面", durationSec: 0.9, kind: "play", name: "slam", options: { seat: "center" } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "13_stamp_盖章印记.wav", title: "盖章印记（STAMP）", note: "封印/标记印章", durationSec: 0.9, kind: "play", name: "stamp", options: { seat: "center" } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "14_riffle_洗牌搓牌.wav", title: "洗牌搓牌（RIFFLE）", note: "绒布搓牌声", durationSec: 0.9, kind: "play", name: "riffle", options: { seat: "center" } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "15_slide_牌面滑动.wav", title: "牌面滑动（SLIDE）", note: "快速滑牌", durationSec: 0.8, kind: "play", name: "slide", options: { seat: "center" } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "16_bell_声音开关铃铛.wav", title: "铃铛（声音开关）", note: "打开声音开关的纸铃", durationSec: 1.1, kind: "play", name: "bell", options: { seat: "center" } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "17_ui_tap_按钮轻点.wav", title: "按钮轻点", note: "常规 UI 点击", durationSec: 0.6, kind: "play", name: "ui_tap", options: { seat: "center" } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "18_ui_tab_切换标签.wav", title: "切换标签", note: "切换模式/标签页", durationSec: 0.7, kind: "play", name: "ui_tab", options: { seat: "center" } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "19_ui_invalid_无效操作.wav", title: "无效操作", note: "非法牌型/不可点击双敲", durationSec: 0.8, kind: "play", name: "ui_invalid", options: { seat: "center" } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "20_ui_warn_提示警告.wav", title: "提示警告", note: "平局加抢/状态警告", durationSec: 0.8, kind: "play", name: "ui_warn", options: { seat: "center" } },
  { group: "01_cards_and_ui", groupLabel: "牌局与界面交互", file: "21_countdown_倒计时滴答.wav", title: "倒计时滴答", note: "最后 5 秒催促滴答", durationSec: 0.7, kind: "play", name: "countdown", options: { seat: "player" } },

  // 02_combos_and_match
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "01_bid_0_不叫.wav", title: "叫地主 · 不叫", note: "选择 0× 不叫", durationSec: 0.8, kind: "play", name: "bid_0", options: { seat: "center", intensity: 0.35 } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "02_bid_1_叫1倍.wav", title: "叫地主 · 1倍", note: "选择 1×", durationSec: 0.9, kind: "play", name: "bid_1", options: { seat: "center", intensity: 0.45 } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "03_bid_2_叫2倍.wav", title: "叫地主 · 2倍", note: "选择 2×", durationSec: 0.9, kind: "play", name: "bid_2", options: { seat: "center", intensity: 0.7 } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "04_bid_3_高倍抢地主.wav", title: "叫地主 · 3~6倍 / 加倍", note: "高倍率叫牌与加倍", durationSec: 0.9, kind: "play", name: "bid_3", options: { seat: "center", intensity: 1.0 } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "05_landlord_fanfare_成为地主号角.wav", title: "成为地主号角", note: "地主确立三和弦号角", durationSec: 1.5, kind: "play", name: "landlord_fanfare", options: { seat: "center", intensity: 1.0 } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "06_multiplier_surge_倍率飙升.wav", title: "倍率飙升", note: "炸弹/加倍倍率翻番", durationSec: 1.3, kind: "play", name: "multiplier_surge", options: { seat: "center", multiplier: 8 } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "07_combo_straight_顺子连对.wav", title: "顺子 / 连对", note: "经典拨弦上行音阶", durationSec: 1.3, kind: "play", name: "combo_straight", options: { seat: "center", cardCount: 6 } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "08_combo_airplane_飞机起飞破空.wav", title: "飞机（起飞破空声）", note: "多普勒风啸+引擎拉升", durationSec: 1.4, kind: "play", name: "combo_airplane", options: { seat: "left", fromSeat: "left", toSeat: "right" } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "09_combo_bomb_炸弹轰鸣.wav", title: "炸弹轰鸣", note: "四张炸弹低频冲击", durationSec: 1.5, kind: "play", name: "combo_bomb", options: { seat: "center", multiplier: 4 } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "10_combo_rocket_王炸冲击.wav", title: "王炸冲击", note: "双王火箭二段轰鸣", durationSec: 1.6, kind: "play", name: "combo_rocket", options: { seat: "center" } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "11_low_card_alert_2张报双.wav", title: "剩余 2 张报双警报", note: "手牌仅剩 2 张提醒", durationSec: 1.1, kind: "play", name: "low_card_alert", options: { seat: "center", cardCount: 2 } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "12_low_card_alert_1张报单.wav", title: "剩余 1 张报单警报", note: "手牌仅剩 1 张急促高音", durationSec: 1.2, kind: "play", name: "low_card_alert", options: { seat: "center", cardCount: 1 } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "13_round_win_本局胜利.wav", title: "本局胜利", note: "胜利号角+拨弦+筹码", durationSec: 2.2, kind: "play", name: "round_win", options: { seat: "center" } },
  { group: "02_combos_and_match", groupLabel: "抢地主、大牌型与结算", file: "14_round_loss_本局落败.wav", title: "本局落败", note: "下行拨弦+收牌", durationSec: 2.0, kind: "play", name: "round_loss", options: { seat: "center" } },

  // 03_hero_skills
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "00_cutin_通用技能特写切入.wav", title: "通用技能特写切入（Cut-in）", note: "撕纸+实录铜管切入", durationSec: 1.2, kind: "play", name: "cutin", options: { seat: "center" } },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "01_caesar_cut_凯撒剪牌.wav", title: "♦K 凯撒 · 剪牌裁切", note: "实录双剪刀+剧场铃", durationSec: 1.2, kind: "play", name: "cut", options: { seat: "center" } },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "02_caesar_hesitation_凯撒剪刀试探.wav", title: "♦K 凯撒 · 剪刀开合试探", note: "思考响应窗口剪刀轻响", durationSec: 1.2, kind: "hesitation" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "03_caesar_stinger_凯撒技能主音.wav", title: "♦K 凯撒 · 分而治之主音", note: "剪刀+撕纸+剧场铃", durationSec: 1.3, kind: "hero", characterId: "caesar" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "04_lahire_stinger_拉海尔狂热冲锋.wav", title: "♥J 拉海尔 · 狂热冲锋", note: "实录军鼓滚奏+铜管冲锋", durationSec: 1.6, kind: "hero", characterId: "lahire" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "05_charles_stinger_查理帝国敕令.wav", title: "♥K 查理 · 律法雕刻", note: "实录火漆盖章+铜管和弦", durationSec: 1.5, kind: "hero", characterId: "h_k_charles" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "06_alexandre_stinger_亚历山大一剑斩结.wav", title: "♣K 亚历山大 · 一剑斩结", note: "倒放剑锋剪响+清鸣", durationSec: 1.4, kind: "hero", characterId: "c_k_alexandre" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "07_hector_stinger_赫克托焚稿升阶.wav", title: "♦J 赫克托 · 焚稿升阶", note: "实录撕纸焚稿", durationSec: 1.2, kind: "hero", characterId: "d_j_hector" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "08_ogier_stinger_奥吉尔宫廷革命.wav", title: "♠J 奥吉尔 · 宫廷革命", note: "倒放撕纸+下行铜管反转", durationSec: 1.5, kind: "hero", characterId: "s_j_ogier" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "09_david_harp_大卫竖琴顺子.wav", title: "♠K 大卫 · 跳阶竖琴顺子", note: "实录竖琴音阶+纸牌", durationSec: 1.6, kind: "play", name: "harp", options: { seat: "center", cardCount: 6 } },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "10_david_stinger_大卫技能主音.wav", title: "♠K 大卫 · 竖琴主音", note: "实录五音竖琴琶音", durationSec: 1.9, kind: "hero", characterId: "s_k_david" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "11_argine_stinger_阿金尼牌序觉醒.wav", title: "♣Q 阿金尼 · 觉醒印记", note: "剧场铃+快速竖琴三音", durationSec: 1.5, kind: "hero", characterId: "c_q_argine" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "12_rachel_stinger_拉结剪纸拼贴.wav", title: "♦Q 拉结 · 剪纸拼贴", note: "绒布滑牌+双脆翻牌", durationSec: 1.2, kind: "hero", characterId: "d_q_rachel" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "13_lancelot_stinger_兰斯洛特红黑律令.wav", title: "♣J 兰斯洛特 · 红黑律令", note: "实录骑士铜管+剧场铃", durationSec: 1.6, kind: "hero", characterId: "c_j_lancelot" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "14_pallas_stinger_帕拉斯开局布伏.wav", title: "♠Q 帕拉斯 · 开局布伏", note: "实录机括锁扣+轻剪", durationSec: 1.3, kind: "hero", characterId: "s_q_pallas" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "15_judith_stinger_朱迪斯带刺蔷薇.wav", title: "♥Q 朱迪斯 · 带刺蔷薇", note: "竖琴三音+撕纸反刺", durationSec: 1.6, kind: "hero", characterId: "h_q_judith" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "16_joker_red_stinger_大王百变小丑.wav", title: "大王 · 百变小丑", note: "竖琴三音+幻影撕纸", durationSec: 1.6, kind: "hero", characterId: "joker_red" },
  { group: "03_hero_skills", groupLabel: "14 位角色技能专属音效", file: "17_joker_black_stinger_小王薛定谔明牌.wav", title: "小王 · 薛定谔明牌", note: "神秘小三度竖琴+滑牌", durationSec: 1.6, kind: "hero", characterId: "joker_black" },
];

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await wait(250);
  }
  throw new Error(`Timed out waiting for Vite dev server at ${url}`);
}

function findChromeExecutable() {
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function encodeWavStereo16(left, right, sampleRate) {
  const numChannels = 2;
  const bitsPerSample = 16;
  const blockAlign = numChannels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const dataSize = left.length * blockAlign;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < left.length; i += 1) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    buffer.writeInt16LE(l < 0 ? Math.round(l * 32768) : Math.round(l * 32767), offset);
    buffer.writeInt16LE(r < 0 ? Math.round(r * 32768) : Math.round(r * 32767), offset + 2);
    offset += 4;
  }
  return buffer;
}

function buildAuditionHtml(results) {
  const groups = [];
  const byGroup = new Map();
  for (const item of results) {
    if (!byGroup.has(item.group)) {
      const g = { id: item.group, label: item.groupLabel, items: [] };
      byGroup.set(item.group, g);
      groups.push(g);
    }
    byGroup.get(item.group).items.push(item);
  }

  const sectionsHtml = groups
    .map(
      (g) => `
      <section class="group">
        <h2>${g.label} <small>(${g.items.length})</small></h2>
        <div class="grid">
          ${g.items
            .map(
              (item) => `
            <article class="card">
              <div class="card-head">
                <strong>${item.title}</strong>
                <span class="meta">${item.actualDurationSec.toFixed(2)}s</span>
              </div>
              <p class="note">${item.note}</p>
              <code class="filename">${item.group}/${item.file}</code>
              <audio controls preload="none" src="./${item.group}/${encodeURIComponent(item.file)}"></audio>
            </article>`,
            )
            .join("\n")}
        </div>
      </section>`,
    )
    .join("\n");

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SKILL POKER 全部音效试听间 (${results.length} 条)</title>
  <style>
    :root { --bg: #f6f7f5; --card: #fdfdfb; --blue: #234987; --red: #d94632; --mint: #9ecbb9; --ink: #1b1c1e; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px clamp(16px, 4vw, 44px) 56px; background: var(--bg); color: var(--ink); font: 500 14px/1.5 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; }
    header { max-width: 1220px; margin: 0 auto 24px; display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 12px; border-bottom: 3px solid var(--blue); padding-bottom: 12px; }
    h1 { margin: 0; font-size: 24px; color: var(--blue); }
    .sub { color: #526075; font-size: 13px; }
    main { max-width: 1220px; margin: 0 auto; display: grid; gap: 28px; }
    .group h2 { margin: 0 0 12px; font-size: 18px; color: var(--red); border-left: 5px solid var(--blue); padding-left: 10px; }
    .group h2 small { color: #5b6677; font-weight: 600; font-size: 13px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(310px, 1fr)); gap: 12px; }
    .card { background: var(--card); border: 1.5px solid #d7dcd7; border-bottom: 3px solid var(--mint); border-radius: 6px; padding: 12px 14px; box-shadow: 0 2px 6px rgba(16, 24, 41, 0.08); display: grid; gap: 6px; }
    .card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
    .card-head strong { color: var(--blue); font-size: 15px; }
    .meta { font: 700 12px/1 ui-monospace, Consolas, monospace; color: var(--red); }
    .note { margin: 0; color: #4f5b6b; font-size: 12.5px; }
    .filename { font-size: 11px; color: #718096; word-break: break-all; }
    audio { width: 100%; height: 36px; margin-top: 4px; }
  </style>
</head>
<body>
  <header>
    <h1>SKILL POKER · 全部音效试听间</h1>
    <div class="sub">共导出 ${results.length} 条 44.1kHz 立体声 WAV（由真实游戏音频引擎离线渲染）</div>
  </header>
  <main>
    ${sectionsHtml}
  </main>
</body>
</html>`;
}

async function main() {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  console.log(`Starting Vite dev server on http://127.0.0.1:${PORT} ...`);
  const viteBin = path.join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "vite.cmd" : "vite");
  const server = spawn(viteBin, ["--port", String(PORT), "--strictPort", "--host", "127.0.0.1"], {
    cwd: CLIENT_DIR,
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });

  let browser;
  try {
    await waitForServer(`http://127.0.0.1:${PORT}/`);
    console.log("Vite dev server ready. Launching headless Chromium...");

    const executablePath = findChromeExecutable();
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ["--autoplay-policy=no-user-gesture-required"],
    });

    const context = await browser.newContext();
    const page = await context.newPage();
    page.on("pageerror", (err) => console.error("[pageerror]", err));
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "domcontentloaded" });

    console.log("Preloading real .ogg samples and baking SynthBank...");
    const preloadStats = await page.evaluate(async (sampleRate) => {
      const [{ PaperSoundEngine }, { AudioBusSystem }, { SynthBank }, { SampleLoader }, { InstrumentBank }] =
        await Promise.all([
          import("/src/paper/audio/engine.ts"),
          import("/src/paper/audio/bus.ts"),
          import("/src/paper/audio/synthBank.ts"),
          import("/src/paper/audio/sampleLoader.ts"),
          import("/src/paper/audio/instrumentBank.ts"),
        ]);

      const warmupCtx = new OfflineAudioContext(2, sampleRate, sampleRate);
      const loader = new SampleLoader();
      await loader.decodeAll(warmupCtx);
      const synth = new SynthBank(warmupCtx);
      await synth.prepare();

      window.__AUDIO_EXPORTER__ = {
        PaperSoundEngine,
        AudioBusSystem,
        InstrumentBank,
        loader,
        synth,
      };
      return {
        registered: loader.registeredCount,
        loaded: loader.loadedCount,
      };
    }, SAMPLE_RATE);

    console.log(`Samples loaded: ${preloadStats.loaded}/${preloadStats.registered}`);

    const results = [];
    for (let i = 0; i < SOUND_CATALOG.length; i += 1) {
      const entry = SOUND_CATALOG[i];
      const rendered = await page.evaluate(
        async ({ spec, sampleRate }) => {
          const { PaperSoundEngine, AudioBusSystem, InstrumentBank, loader, synth } = window.__AUDIO_EXPORTER__;
          const totalFrames = Math.ceil(sampleRate * spec.durationSec);
          const offline = new OfflineAudioContext(2, totalFrames, sampleRate);
          Object.defineProperty(offline, "state", { get: () => "running", configurable: true });
          offline.resume = async () => {};

          const buses = new AudioBusSystem(offline);
          // Lock gains cleanly at t=0 for crisp audition volume (preserving exact track ratios)
          const prefs = buses.currentPreferences;
          buses.masterGain.gain.cancelScheduledValues(0);
          buses.masterGain.gain.setValueAtTime(0.95, 0);
          for (const track of ["sfx", "ui", "stinger", "bgm"]) {
            const v = track === "bgm" ? 0 : prefs.tracks[track].volume;
            buses.trackInputs[track].gain.cancelScheduledValues(0);
            buses.trackInputs[track].gain.setValueAtTime(v, 0);
            buses.trackSends[track].gain.cancelScheduledValues(0);
            buses.trackSends[track].gain.setValueAtTime(v, 0);
          }

          const instrumentBank = new InstrumentBank(loader);
          await instrumentBank.prepare(offline, buses);

          const engine = new PaperSoundEngine();
          engine.context = offline;
          engine.buses = buses;
          engine.synthBank = synth;
          engine.sampleLoader = loader;
          engine.instrumentBank = instrumentBank;

          if (spec.kind === "hesitation") {
            engine.playCaesarHesitation("center");
          } else if (spec.kind === "hero") {
            engine.playHeroStinger(spec.characterId, "center", 1);
          } else {
            engine.play(spec.name, spec.options ?? {});
          }

          // Allow CueArbiter's 45ms batch window to flush into OfflineAudioContext
          await new Promise((r) => setTimeout(r, 85));

          const audioBuffer = await offline.startRendering();
          const left = audioBuffer.getChannelData(0);
          const right = audioBuffer.getChannelData(1);

          // Find peak, RMS, and trim trailing silence (keeping 0.18s reverb tail)
          let peak = 0;
          let sumSq = 0;
          let lastNonSilent = 0;
          const threshold = 0.0008;
          for (let n = 0; n < left.length; n += 1) {
            const al = Math.abs(left[n]);
            const ar = Math.abs(right[n]);
            const m = al > ar ? al : ar;
            if (m > peak) peak = m;
            sumSq += (left[n] * left[n] + right[n] * right[n]) * 0.5;
            if (m > threshold) lastNonSilent = n;
          }
          const rms = Math.sqrt(sumSq / Math.max(1, left.length));
          const trimFrames = Math.min(
            left.length,
            Math.max(Math.ceil(sampleRate * 0.25), lastNonSilent + Math.ceil(sampleRate * 0.18)),
          );

          // Transfer compact Int16 base64 string back to Node
          const pcm = new Int16Array(trimFrames * 2);
          for (let n = 0; n < trimFrames; n += 1) {
            const l = Math.max(-1, Math.min(1, left[n]));
            const r = Math.max(-1, Math.min(1, right[n]));
            pcm[n * 2] = l < 0 ? Math.round(l * 32768) : Math.round(l * 32767);
            pcm[n * 2 + 1] = r < 0 ? Math.round(r * 32768) : Math.round(r * 32767);
          }
          const bytes = new Uint8Array(pcm.buffer);
          let binary = "";
          const chunk = 0x8000;
          for (let offset = 0; offset < bytes.length; offset += chunk) {
            binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
          }
          return {
            base64Pcm: btoa(binary),
            frames: trimFrames,
            peak,
            rms,
          };
        },
        { spec: entry, sampleRate: SAMPLE_RATE },
      );

      const groupDir = path.join(OUT_DIR, entry.group);
      fs.mkdirSync(groupDir, { recursive: true });
      const pcmBuf = Buffer.from(rendered.base64Pcm, "base64");
      const left = new Float32Array(rendered.frames);
      const right = new Float32Array(rendered.frames);
      for (let n = 0; n < rendered.frames; n += 1) {
        left[n] = pcmBuf.readInt16LE(n * 4) / 32768;
        right[n] = pcmBuf.readInt16LE(n * 4 + 2) / 32768;
      }
      const wavBuffer = encodeWavStereo16(left, right, SAMPLE_RATE);
      const outPath = path.join(groupDir, entry.file);
      fs.writeFileSync(outPath, wavBuffer);

      const actualDurationSec = rendered.frames / SAMPLE_RATE;
      results.push({
        ...entry,
        outPath,
        actualDurationSec,
        peak: rendered.peak,
        rms: rendered.rms,
      });

      const status = rendered.peak > 0.002 ? "OK" : "WARN_QUIET";
      console.log(
        `[${String(i + 1).padStart(2, "0")}/${SOUND_CATALOG.length}] ${status} ${entry.group}/${entry.file} (${actualDurationSec.toFixed(2)}s, peak=${rendered.peak.toFixed(3)})`,
      );
    }

    const htmlPath = path.join(OUT_DIR, "index.html");
    fs.writeFileSync(htmlPath, buildAuditionHtml(results), "utf8");

    const quiet = results.filter((r) => r.peak <= 0.002);
    console.log(`\nExported ${results.length} WAV files + audition page to ${OUT_DIR}`);
    if (quiet.length > 0) {
      console.error(`WARNING: ${quiet.length} files had low/zero signal:`, quiet.map((q) => q.file));
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close();
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      server.kill("SIGTERM");
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
