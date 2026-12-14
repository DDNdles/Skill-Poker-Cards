# 目标与修改边界（Persona 5 极高张力 × 实体立体剪纸演出与动效重构）

在现有 `packages/client/` 完整 14 角色可玩客户端的基础上，为《Skill Poker Cards（技能斗地主）》构建一套**“女神异闻录 5（Persona 5）式戏剧张力 × 五色哑光立体剪纸工艺”**的高表现力动效、全屏/桌面特效、物理震动与程序化拟音系统，彻底解决当前角色技能、顺子、连对、飞机、炸弹/王炸、叫地主与过牌（PASS）表现力偏弱的问题。

- **严格修改边界**：
  - 仅允许修改或新增 `packages/client/` 下的前端代码与样式（推荐新增 `packages/client/src/paper/vfx.ts`、`packages/client/src/paper/vfx.css`，并接入 `packages/client/index.html`、`packages/client/src/main.ts`、`packages/client/src/paper/motion.ts`、`packages/client/src/paper/sound.ts`、`packages/client/src/ui/gameApp.ts`、`packages/client/src/client-extras.css`）。
  - **严禁修改** `packages/game-core/`、`packages/server/`、`characters/la-hire.md`、`characters/caesar.md` 及任何博弈规则与网络协议。
- **核心保留项**：100% 保留 14 位巴黎正典角色选角与单机/联机双模式、全部 8 个桌面内联技能交互条（`decree-bar` / `trap-bar` / `rachel-bar` / `hector-bar` / `bluff-bar` / `challenge-bar` / `judith-bar` / `caesar-bar`）、出牌/划选/拖拽/快捷键链路与反作弊视图。

---

# 一、核心审美法典：P5 戏剧张力 × 五色哑光剪纸（绝不违背现有画风）

Persona 5 视觉张力的本质并非廉价手游发光或霓虹粒子，而是**高反差斜切构图、撕裂卡纸条带、错位剪贴报刊字排（Ransom-Note Typography）、极短顿帧（Hit-Stop）与高反差冲击帧（Impact Frame）**——这与本作的实体剪纸工艺天然同源。所有新增特效必须死守以下视觉律令：

1. **严守五色哑光卡纸色系**：只允许使用工作台灰白 `#F6F7F5` / `#E2E4E0`、纯白厚卡纸 `#FDFDFB`、克莱因钴蓝 `#294E8F`、珊瑚朱红 `#E14E3B`、鼠尾草薄荷绿 `#A4C9B8`、漆黑 `#1B1C1E`（可辅以极克制深蓝底边 `#203C6C`）。**严格禁止**霓虹外发光（`box-shadow` 彩色 blur glow）、写实火焰/闪电贴图、泛黄棉纸纹理、彩虹渐变或廉价圆点粒子。
2. **纸艺实体材质贯彻到每一帧特效**：
   - 冲击波 = **锯齿星芒厚卡纸切片**（带 `#FDFDFB` 白边与真实层间阴影）；
   - 速度线 = **锐利楔形斜切黑/白/红纸条**；
   - 火焰/斩击/气流 = **几何锯齿剪纸火舌、实体剪刀刀光、多层折纸纸飞机与撕裂纸带**；
   - 喊话与牌型标题 = **斜倾错位剪纸字块**（不同字/中英标签分落于朱红/漆黑/纯白/钴蓝微倾卡纸片上，形成 P5 式高对比排版）。
3. **P5 标志性动力学节奏（Snappy Hard-In → Crisp Hold → Whip-Out）**：
   - 淘汰黏糊缓慢的 `ease-in-out` 淡入淡出。所有 Cut-In 与大字印章采用**极速爆发入场（`90–140ms`，带强烈过冲 `cubic-bezier(0.12, 1.32, 0.24, 1)` 或 2–3 帧定格硬切）→ 清晰定格停顿（`260–520ms`）→ 斜向高速抽离（`130–180ms`）**。

---

# 二、演出引擎架构（`src/paper/vfx.ts` + `src/paper/vfx.css`）

在 `#app` 与 `#table` 上构建互不阻塞的**三层非拦截演出架构**（所有层统一 `pointer-events: none`，永不拦截点击/划选/响应按钮）：

1. **桌面贴合层（`#table-vfx-layer`，位于 `#table` 内部、牌布之上、出牌区近层）**：负责顺子疾驰轨、琴弦波纹、锁色封条、清墩扫纸气流、敕令盖章与桌心冲击波纹。
2. **全屏戏剧舞台层（`#vfx-stage`，挂载于 `#app`，`z-index: 620`）**：
   - **DOM/SVG 编导层**：承载 P5 斜切人物 Cut-In 条带（直接复用 `/assets/characters/*.svg#bust`）、高反差冲击帧（Impact Frame）、折纸飞机全屏穿行、巨型剪刀十字斩、叫地主/加冕横幅，以及**精准锚定在牌面上方的 PASS 过牌印章层**。
   - **单实例 High-DPI 2D `<canvas>` 物理纸屑与速度线层**：基于 `dt` 限幅的真实物理粒子系统（重力、空气阻力、三维翻面自旋压扁投影），绘制锐利多边形卡纸碎屑、花色剪影纸片（`♠ ♥ ♣ ♦`）、斜切速度楔与爆炸冲击环，**严禁每帧创建上百个 DOM 粒子**。
3. **物理阻尼桌台震动器（`TableShakeController`）**：
   - 驱动牌桌视觉层与倍率勋章产生真实**弹簧阻尼多轴回弹震动**（`translate3d(x, y, 0) rotate(deg)`），支持轻/中/重三档脉冲（如四带二/抢地主 `6–8px`、炸弹 `14px / 1.4deg`、王炸 `22px / 2.2deg`），同时支持 `45–80ms` 顿帧（Hit-Stop）后再释放震动。
   - **铁律**：震动动画结束或被中断时**必须精确归零 `transform`**，且绝不污染 `SkillPokerApp.measure()` 的 `this.desk` 坐标测量，也绝不在 `#app` 上触发滚动条。

---

# 三、五大核心演出清单（全部绑定真实 `GameEvent`）

在 `packages/client/src/ui/gameApp.ts` 的 `handleGameEvents(events)` 中，依据真实事件与 `event.combo.kind` 全量驱动以下演出（不再只弹一行平淡 `toast`）：

## 1. 牌型特效（全屏 + 牌桌 + 震动分层递进）
- **炸弹（`BOMB_TRIGGERED` `kind: "bomb"` / `CARDS_PLAYED` `bomb`）**：
  - `50ms` 顿帧 + 1–2 帧高反差黑白红斜切冲击帧（Impact Frame）→ **桌台中重度物理震动（~14px / 1.4deg 阻尼回弹）** + 桌面已有手牌/倍率章受冲击轻弹 → 桌心炸裂 3 层锯齿星芒卡纸环 + Canvas 爆射 35+ 旋转五色卡纸碎屑与花色纸片 → 全屏斜切撕裂横幅 **`BOMB! · 炸弹`** 甩入抽离 → 顶部 `#multiplier-value` 倍率章重击盖章弹跳并迸出纸星。
- **王炸（`BOMB_TRIGGERED` `kind: "rocket"` / `CARDS_PLAYED` `rocket`）**：
  - 最高规格 P5「总攻击」级双段爆发！红王（`joker-red.svg#bust`）与黑王（`joker-black.svg#bust`）分别从左上朱红条带与右下漆黑条带**对冲斜切合击** → `80ms` 顿帧 + 2 帧反色网点冲击帧 → **桌台与席位重度物理摇晃（~22px / 2.2deg）** → 全屏 `X` 形双道纸面撕裂斩痕 + 60+ 纸屑暴风 + 错位报刊巨字 **`ROCKET!! · 天王炸`** → 倍率章爆发盖章。
- **顺子（`CARDS_PLAYED` `straight`）与连对（`double_straight`）**：
  - 出牌落地升级为**高速多米诺顺次甩拍（错峰 `24ms` 波浪弹落）**。
  - 同步在 `#table-vfx-layer` 与全屏侧缘拉出一条**斜切疾驰折纸轨**（钴蓝/薄荷/纯白交错锯齿箭头带），轨面上按顺序弹出实际出牌点数的剪纸阶梯徽标（如 `5 › 6 › 7 › 8 › 9`），并高速甩出 **`STRAIGHT · 顺子`** 剪纸斜标与尾流纸屑；**连对**升级为**双轨并驰丝带** + **`DOUBLE STRAIGHT · 连对`** 双层印章。
  - 若出牌者为 **♠K 大卫（`s_k_david`）**，顺子自动升级为专属**「竖琴跳音」变体**：横贯牌桌拉出 5 道紧绷剪纸琴弦，跳格牌（如 `3-5-7-9-J`）依次拨弦颤动并弹出剪纸音符。
- **飞机（`airplane` / `airplane_single` / `airplane_pair`）**：
  - 一架高精多层实体剪纸**立体折纸机 SVG**（纯白/朱红/钴蓝折叠机翼 + `#die` 白边 + `#layer` 投射桌影）从出牌者方向**大仰角斜穿全屏掠过牌桌**，身后拉出 3 条锯齿撕裂纸带气流与旋转碎纸尾迹，伴随牌桌轻微气流抖动（`~5px`），并斜拍出 **`AIRPLANE · 飞机`**（带翅时附挂锯齿副签 **`+单翼` / `+双翼`**）。
- **四带二（`four_two_singles` / `four_two_pairs`）与长阵加冕（`LONG_COMBO_SURGED`）**：
  - 四带二：桌心砸落四柱钴蓝/漆黑卡纸重压框 + 轻震（`~7px`）+ **`4+2 · 重压`** 印章。
  - 查理「长阵加冕」：朱红/钴蓝帝国绶带自顶部倍率章斜劈至桌心，弹出 **`长阵加冕 ×N`** 并震动倍率章。

## 2. 叫地主 & 定地主加冕演出（`BID_PLACED` / `LANDLORD_DECIDED`）
- **叫分（`BID_PLACED`）**：每次叫分在对应席位牌区上方拍出高张力 P5 斜切纸章：
  - `0分` → 薄荷/灰黑斜切退场签 **`不叫 / PASS`**；
  - `1分 / 2分` → 钴蓝/纯白锯齿筹码重章 **`叫 1 分!`** / **`叫 2 分!!`** 伴随速度放射线；
  - `3分` → **触发简版 P5 人物斜切 Cut-In**（展示叫分者 `#bust` + 珊瑚朱红背景）+ 巨型 **`3分 · 抢地主!!`** 撕纸宣言 + 轻震（`~8px`）。
- **定地主加冕（`LANDLORD_DECIDED`）**：
  - 展开一记极具仪式感的 **P5 地主加冕斜切横幅**（地主角色 `#bust` 放大滑入 + **`LANDLORD · 地主加冕`** 错位报刊字排 + 放射速度纸楔），3 张底牌翻开时伴随清脆纸扇碎屑爆发，实体剪纸皇冠带高空砸落弹跳与星芒冲击落于地主席位。

## 3. PASS 过牌动效（明确锚定在“牌的上面”）
- 彻底摆脱此前藏在角落的小气泡：当任意席位触发 `PASSED` 时，在**该席位牌面的正上方**直接拍下一枚 P5 风格**折角锯齿剪纸 `PASS · 过` 印章**（`z-index > 560` 压在牌面上方，但严格 `pointer-events: none` 绝不阻挡操作）：
  - **左家过牌**：精准锚定在 `#left-stack` 牌扇正上方（略向桌心倾斜 `+7deg`）；
  - **右家过牌**：精准锚定在 `#right-stack` 牌扇正上方（略向桌心倾斜 `-7deg`）；
  - **我方过牌**：精准锚定在我方底部手牌扇（`handStart..handEnd` 中轴、手牌上缘至中上部区域）正上方，醒目大方且约 `900ms` 利落侧滑收走。
- **印章动效**：入场采用 `scale(1.52) rotate(-12deg) → scale(0.93) → scale(1)` 暴力拍纸过冲 + 背后两道瞬闪白/黑短斜切速度痕，退场沿斜角高速抽纸离场。
- **清墩回先手（`event.trickCleared === true`）**：紧接第二声 PASS 后，牌桌中央刮过一道斜向薄荷/白**清墩扫纸气流带**，将旧桌牌利落扫散并闪出轻快的 **`NEW LEAD · 自由领出`** 剪纸标。

## 4. 全员 14 位巴黎角色技能专属 P5 Cut-In 体系
构建可复用的 **`HeroCutInBanner`** 组件，按演出重量分为**「终极全屏斜切 Cut-In（`750–920ms`）」**与**「疾速半幅/眼部斜切 Snap Cut-In（`420–560ms`）」**两档，既极致炸裂又不拖慢快节奏对局；每位角色均使用真实 `/assets/characters/*.svg#bust` 与专属五色剪纸视觉母题：

| 角色 | 触发事件 | 演出等级 | P5 × 剪纸专属视觉签名 |
| :--- | :--- | :---: | :--- |
| **♥J 拉海尔** | `LA_HIRE_AWAKENED` / `DOUBLE_RECEIVE_UPDATED` | 终极 / 轻击 | 蓝红双戟交叉斜劈 Cut-In + 双重冲击波砸桌；`double-receive` 印记震动弹射 |
| **♦K 凯撒** | `CAESAR_CUT` | 终极 | **全屏巨型剪纸剪刀刃对剪刀光** + `55ms` 顿帧 + 桌台轻震 + 被剪桌牌沿中线物理撕碎飞散 |
| **♣Q 阿金尼** | `ARGINE_AWAKENED` / `ARGINE_LETTER_ADDED` | 终极 / 疾速 | 折扇辐射状多片纸带扫屏 Cut-In；复制字母牌时从桌心弹出 `J/Q/K/A` 镂空纸印飞入手牌 |
| **♠Q 帕拉斯** | `PALLAS_TRAP_TRIGGERED` / `PALLAS_TRAP_DISARMED` | 终极 / 疾速 | 桌牌骤然弹开锯齿**剪纸捕兽夹/贝壳盾反客斩** + 侧颜 Cut-In + 牌权夺回波；拆伏时剪断红封条 |
| **♠J 奥吉尔** | `OGIER_REVOLUTION_TRIGGERED` | 终极 | 漆黑+朱红反色革命斜切 Cut-In + 桌心巨型 `3 ⇄ 2` 旋转倒置徽章 + 桌布极速透视反转震动 |
| **♣J 兰斯洛特** | `LANCELOT_COLOR_LOCKED` | 疾速 | 纹章盾砸桌向左右弹出贯穿桌布的红（`♥♦`）或黑（`♠♣`）锯齿锁色剪纸封条 |
| **♣K 亚历山大** | `ALEXANDRE_TRICK_CLEARED` | 终极 | 狮头纹章 + `21 / 8` 圣数斜斩 Cut-In，一道极速锐白剑痕横断桌牌清场并迸发先手脉冲 |
| **♦Q 拉结** | `RACHEL_DRAWN` / `RACHEL_PICKED` | 疾速 | 3 片锯齿剪纸拼贴碎块飞旋聚合呈现预览，拿走时带拼贴虚线轨迹弹入手牌 |
| **♠K 大卫** | 己方打出 `straight` | 桌台专属 | 5 根横贯牌桌的剪纸竖琴弦依次拨动颤鸣 + 跳格点位音符纸片跳起 |
| **♦J 赫克托** | `HECTOR_BURNED` | 终极 | 明弃废牌被**几何锯齿朱红剪纸火舌**吞噬焚毁 + 主牌上方冲起阶梯升阶箭簇（`→ K / A / 2`）+ 侧颜 Cut-In |
| **大王 红王** | `DIRECTION_REVERSED` | 疾速 | 牌桌中央轰然展开巨型环形转向纸箭（`↻ / ↺`）急刹逆转 + 三叉铃铛纸屑旋转爆散 |
| **小王 黑王** | `BLUFF_PLAYED` / `BLUFF_CHALLENGE_RESULT` | 疾速 / 终极 | 扣牌落桌盖下漆黑 `?` 帷幕封条；掀牌揭晓触发 P5 审判斜切：**`LIAR! 抓包!!`**（朱红爆碎+摇桌）或 **`TRUTH! 反杀!!`**（钴蓝冲击波） |
| **♥Q 朱迪斯** | `JUDITH_THORN_TRIGGERED` | 疾速 | 桌牌间暴长带白边的珊瑚红**剪纸蔷薇棘蔓弧线**抽牌/塞牌，末端绽开几何纸玫瑰 |
| **♥K 查理** | `CHARLES_DECREE_CHOSEN` | 终极 | 巨型帝国火漆王剑敕印自天而降**重重盖章桌心**（带微震与纸屑），随后缩入 `#table-rules-strip` |

## 5. 程序化 Web Audio 打击/纸艺拟音扩展（`src/paper/sound.ts`）
在保持零外部音频文件与静音开关兼容的前提下，扩展 `PaperSoundName` 新增以下纯 Web Audio 合成拟音并与顿帧/冲击帧精准同步：
- `bomb`（低频厚纸鼓冲击 + 撕裂白噪爆破 + 封蜡钟鸣）
- `rocket`（双声部急升撕纸呼啸 + 双重重锤低频 + 高张力和弦）
- `straight`（高速上行五声纸牌弹拨琶音）
- `harp`（大卫跳格顺专属清脆拨弦和弦）
- `plane`（带通滤波纸飞机掠空多普勒风声）
- `cutin`（P5 式利落切纸/鞭抽瞬态音 + 清脆边鼓击打）
- `pass`（干脆的闷拍纸面落章音）
- `stamp`（厚重火漆/叫分盖章低频闷响）

---

# 四、真实性不变量、主动扩张与防坑守卫（Do-Not-Break Guards）

1. **物理真实性与性能底线**：Canvas 粒子与桌台震动必须基于 `requestAnimationFrame` 的 `dt`-clamped 真实弹簧/重力物理积分，禁止用固定 CSS 抖动硬循环敷衍；高并发连续触发特效时稳定 60fps，且所有临时 DOM/Canvas 动画在 `Motion.interrupt()`、再来一局、返回大厅时 100% 清理，零 DOM 泄漏、零残留遮罩。
2. **绝不阻塞响应窗与交互**：`#vfx-stage`、`#table-vfx-layer` 与所有 PASS 印章、Cut-In 横幅一律 `pointer-events: none`；即使正在播放爆炸或 Cut-In，玩家依然能立刻点击 `caesar-bar` / `challenge-bar` / `judith-bar` 或选牌操作，且新切入的重大事件能够平滑抢占/叠层而不死锁。
3. **动态坐标锚定与零偏移**：PASS 印章与牌桌特效必须动态读取实时 `this.desk`（及窗口 `resize` 后的最新矩形），保证在 `1440×900`、`1280×720` 与窄屏下均精准落在对应席位**牌面正上方**，绝不裁切出屏或错位。
4. **震动安全隔离**：桌台震动只作用于视觉渲染 transform，绝不引发页面滚动条（确保 `#app` `overflow: hidden`），且震动期间或结束后不破坏出牌落点与手牌悬停命中。
5. **可访问性与无障碍退化**：当系统开启 `prefers-reduced-motion: reduce` 时，自动关闭高反差闪屏（Impact Frame）与剧烈桌台摇晃，改为柔和清晰的静态剪纸徽章与极短淡现，保障视觉舒适度。
6. **允许 2 处克制的主动扩张（Bounded Expansion）**：在不违背五色剪纸法典的前提下，鼓励自主补充 2 处提升质感的微演出（例如：连出压制或剩 1–2 张报单/报双时席位旁弹出 P5 警报剪纸纸签 `LAST 1!`；或结算胜负时叠加一层纸屑礼炮与胜/败斜切印章）。
7. **调试与验收钩子**：在 `window.SkillPoker` 上暴露非侵入式演出触发方法 `triggerVfxDemo(name: string)`（支持 `bomb` / `rocket` / `straight` / `double_straight` / `airplane` / `pass_left` / `pass_right` / `pass_player` / `bid3` / `landlord` / 全部 14 位角色 `characterId`），仅播放前端视觉与音效而不篡改核心牌局状态，便于即时逐项验收。
8. **TypeScript 严格安全**：零 `any`、零不安全 `as` 强转、零空引用崩溃。

---

# 五、交付前自检与浏览器实测验收清单（Verification）

完成改造后，必须依次执行以下全部校验并通过：

1. **构建与单测零回归**：
   ```powershell
   pnpm --filter @skill-poker/game-core build
   pnpm typecheck
   pnpm test
   pnpm build
   ```
   确认全部 `exit 0`、0 TypeScript 错误、28/28 既有单测全绿。
2. **本地浏览器实测（`1440×900` 与 `1280×720`）**：启动预览服务打开客户端，逐项触发并目视核验（可结合真实人机对局与 `window.SkillPoker.triggerVfxDemo(...)`）：
   - **炸弹 & 王炸**：确认可见顿帧冲击帧、**桌台真实物理摇晃**、锯齿星芒与 Canvas 纸屑爆发、倍率章弹跳，震动结束后桌台精确复位且无滚动条；
   - **顺子 / 连对 / 飞机 / 四带二**：确认桌台与全屏特效清晰炸裂（顺子疾驰轨含真实点数、大卫跳格顺有琴弦波动、折纸飞机带纸带尾迹掠过牌桌）；
   - **叫地主 & 定地主**：确认叫分斜切纸章（尤其 `3分` Cut-In）与地主加冕横幅/皇冠落位张力十足；
   - **PASS 过牌**：分别验证左家、右家、我方过牌时，剪纸 `PASS · 过` 印章**精准落在各自牌面正上方**且不遮挡后续点牌，清墩时触发扫纸气流；
   - **14 角色技能 Cut-In**：抽检并跑通至少包含凯撒（全屏剪刀斩）、拉海尔（觉醒双接）、奥吉尔（革命反转）、赫克托（锯齿纸焰升阶）、小王（掀牌审判）、红王（逆流转向）、查理（帝国盖章）在内的角色演出，确认所有 `/assets/characters/*.svg#bust` 清晰渲染无裁切、控制台 0 报错、快速连续触发与再来一局后 `#vfx-stage` 无残留节点。
