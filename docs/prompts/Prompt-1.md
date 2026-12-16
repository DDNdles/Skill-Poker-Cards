# 目标与架构边界（游戏核心引擎、权威联机后端与 Codex 前端整合）

将《Skill Poker Cards（技能斗地主）》从 `design/` 视觉原型推进为可真实游玩的 **TypeScript + pnpm Monorepo 完整可运行工程**，实现“**多人联机优先的权威后端 + 零依赖共享核心引擎 + 无损整合 Codex 立体剪纸前端（单机过渡 & 联机双模无缝切换）**”。

- **严格工程边界**：
  - 仓库根目录搭建 `pnpm` Workspace：
    - `packages/game-core`：纯 TypeScript 斗地主规则引擎、7 钩子技能框架、含响应窗口（`pending_resolve`）的权威状态机、`Zod` 指令/状态契约、视角脱敏投影器与非作弊启发式 AI（**零 DOM / 零浏览器 / 零 Node / 零渲染引擎依赖**）。
    - `packages/server`：权威联机服务端（`Node.js` + `Colyseus` + `Zod`），直接复用 `packages/game-core`，负责好友房号开房/加入、AI 补位、服务端权威校验、隐藏手牌隔离、响应窗口计时与三层防拖延预算、断线重连及保守 AI 托管。
    - `packages/client`：轻量 Vite + TypeScript 表现层（**暂不引入重型渲染引擎**），**100% 无损继承并驱动 `design/` 中 Codex 产出的立体剪纸视觉、动画与拟音**，仅替换原型中的假逻辑 `design/game.js`，通过统一会话适配器（`LocalSessionAdapter` / `ColyseusSessionAdapter`）同时支持**开箱即玩的单机人机**与**真实多人联机**。
  - **严禁改动的文件**：不得修改 `characters/la-hire.md`、`characters/caesar.md`、`research/` 下的任何文件，也不得破坏 `design/` 原型目录（资产以构建期同步或相对引用方式接入 `packages/client`）。

---

# 一、`packages/game-core` 权威规则与状态机契约（Strict Contract）

## 1. 标准三人 54 张斗地主规则内核（`analyze` / `compare` / `generateMoves`）
- **统一牌型结构签名**：`{ kind, mainRank, length, chainLength, bombTier }`，完整覆盖全部 14 种合法牌型：
  `single`、`pair`、`triple`、`triple_one`、`triple_pair`、`straight`（5–12 张）、`double_straight`（≥3 对）、`airplane`（≥2 组三张）、`airplane_single`、`airplane_pair`、`four_two_singles`、`four_two_pairs`、`bomb`、`rocket`。
- **写死防分歧硬边界**：
  1. 顺子、连对、飞机主体**严禁包含 `2` 与大小王**；
  2. `four_two_*`（四带二）**不是炸弹**、不具备炸弹压制权，且**禁止四带一**；`triple_one` 不可压 `triple`；一对王仅作 `rocket`（王炸）不可拆带；
  3. 飞机翅膀不可单对混带，且单牌翅膀不可含 4 张同点造成歧义；`analyzeCombo(cards)` 对任意牌组给出唯一确定性结果或 `null`；
  4. 大小压制：`rocket` > `bomb`（比点数）> 同 `kind` 且同 `length` 的更高 `mainRank` 牌型；
  5. 倍率公式：`baseScore × bid(1|2|3) × 2^(bombCount + rocketCount) × springFactor(2|1)`（预留可选封顶配置 `maxMultiplier`，Mode 1 默认不设人为低顶或配置为 `256` 并在结算分项展示）。

## 2. 多人联机优先的权威状态机与事件流
- **完整阶段流转**：
  `character_select` → `dealing` → `bidding`（3 人均不叫自动重发，最多 2 次，第 3 次首叫强制 1 分）→ `landlord_reveal` → `turn_play` → **`pending_resolve`（出牌后响应打断窗口）** → `turn_advance` → `round_end`。
- **7 类标准技能触发钩子（为全 14 角色预留扩展接口）**：
  `onGameStart`、`onTurn`、`onLead`、`onBeat`、`onBeaten`、`onPass`、`onAnyPlay`。
- **事件驱动表现总线（`GameEvent[]`）**：
  - 每次 `dispatch(command)` 严格校验合法性后返回 `{ ok, state, events, error? }`；
  - 发射有序强类型事件（`DEALT`、`BID_PLACED`、`LANDLORD_DECIDED`、`CARDS_PLAYED`、`RESPONSE_WINDOW_OPENED`、`CAESAR_CUT`、`REACTION_HESITATED`、`RESPONSE_WINDOW_CLOSED`、`LA_HIRE_AWAKENED`、`DOUBLE_RECEIVE_UPDATED`、`PASSED`、`BOMB_TRIGGERED`、`ROUND_SETTLED`），确保本地单机与远端联机触发完全一致的前端剪纸动效与音效。
- **反作弊视角脱敏（`projectStateForSeat(state, viewerSeat)`）**：
  - 任何发往客户端的视图快照**严禁包含其他席位的具体手牌 ID**（仅暴露 `handCount`、明牌底牌、公开桌牌与公开角色资源计数）；
  - 同样**严禁向对手暴露任何玩家的响应预设模式（`AUTO / ON / OFF`）**，防止信息泄露。

## 3. Demo 首发双角色精准规则裁定
严格对齐 `characters/la-hire.md` 与 `characters/caesar.md`，完整保留“有优点也有缺点”的双刃剑博弈：

1. **♥J 拉海尔（La Hire · 【狂热冲锋】被动觉醒）**：
   - **觉醒计数**：拉海尔在农民阵营时，**己方农民阵营两人累计出牌达到 `13` 张**觉醒；在地主阵营时，**自身累计出牌达到 `10` 张**觉醒。
   - **双接压制（双刃剑）**：觉醒后拉海尔每次出牌，立即为**紧邻下家（不论敌友）**施加 `doubleReceive` 状态（`required = 2, completed = 0`）：
     - 下家必须**连续打出两手合法压制牌**：第 1 手压过拉海尔桌牌，第 2 手压过自己的第 1 手；
     - **反制破除**：下家第 1 手若直接打出**炸弹或王炸**，直接击破双接压制（1 手即完成接牌）；
     - **零死锁终局保护**：下家第 1 手即出完最后手牌时，直接获胜结算，无需强求第 2 手；
     - **合法性防卡死约束**：双接激活时，下家若打非炸弹第 1 手，引擎校验其剩余手牌必须满足“出完即胜”或“至少存在 1 手可压过第 1 手的后续合法牌”，防止打出半截无法收尾的死局；若下家直接选择 `PASS`，双接状态清空，轮到再下一家按常规 1 手接牌。
2. **♦K 凯撒（Julius Caesar · 【分而治之】主动响应打断）**：
   - **资源额度**：每局 `charges = 2` 次主动发动机会，总计 `quota = 4` 张削牌额度（单次发动可削 `1 ~ min(3, quota, tableCards.length - 1)` 张，至少留 1 张）。
   - **三条件静默门控**：仅当 `①凯撒席位有剩余 charges 与 quota ∧ ②当前桌牌张数 ≥ 2 且存在至少一种合法削牌子集 ∧ ③该玩家响应开关不为 OFF ∧ ④出牌者尚未出完最后一张牌（终局防复活保护）` 时才开启 `pending_resolve` 窗口，其余情况 **100% 静默瞬间放行**。
   - **残牌合法性硬约束 & 实时预览 API**：
     - 削去指定牌后，桌上剩余牌**必须构成合法斗地主牌型**（`analyzeCombo(remaining) !== null`），否则禁止确认；
     - 暴露纯函数 `previewCaesarCut(tableCards, removeIds) => { legal, remainingCombo, reason? }`，供前端选牌瞬间实时展示“削去 3 张后桌面变为：单张 A”。
   - **窗口计时与超时默认**：
     - 联机标准 `5s`（同回合多次触发递减 `6s → 4s → 3s`，最后 `2s` 发脉冲预警），超时 **100% 默认放过（`reaction_pass`）**，绝不替玩家浪费稀有次数；单机过渡版沿用同一状态机字段，玩家侧放宽倒计时不强催。

## 4. 非作弊启发式人机 AI（`packages/game-core/src/ai`）
- **零读心红线**：AI 决策函数仅接收 `projectStateForSeat(state, aiSeat)` 脱敏视图（只能看自己手牌 + 公开已出牌记牌器），因此可同时作为**单机对手**与**联机断线托管 AI**。
- **性能预算**：单次出牌/响应计算严格控制在 **`< 100ms`**。
- **战术与演技**：
  - 叫分基于牌力估值（大小王、2、A、炸弹、手数拆牌）；出牌理解农民配合与地主控场、拉海尔双接校验（会提前算清两手连续解或用炸弹破除）；
  - **凯撒 AI 响应演技**：返回自然思考延迟（`650ms–1400ms`），评估“削炸弹/拆长顺/掩护队友”收益；当持有次数但主动放弃削牌时发射 `REACTION_HESITATED` 事件，供前端表现 0.5s“剪刀微动又收手”的博弈张力；断线托管模式下切换为**保守策略**（不随意浪费稀有主动技与炸弹）。

---

# 二、`packages/server` 权威联机后端（`Node.js` + `Colyseus` + `Zod`）

1. **服务配置与健康检查**：端口从环境变量 `PORT` 读取（默认 `2567`），提供 `GET /health` 返回 `{ status: "ok", rooms }`，支持 CORS 供本地 Vite 前端联调。
2. **房间模型（`SkillPokerRoom`）**：
   - 支持 **6 位房间号创建/加入**、**快速匹配**、以及 **房主一键「AI 补齐开局」**（方便单人本地联调完整联机链路，也支持 2–3 真人开黑）。
   - 所有客户端消息（`select_character`、`set_ready`、`place_bid`、`play_cards`、`pass`、`caesar_cut`、`reaction_pass`、`set_reaction_mode`、`rematch`）必须先经 `Zod` Schema 校验再交 `game-core` 执行，非法指令返回明确错误码与原因，绝不崩溃房间进程。
3. **联机三层防拖延与断线重连**：
   - 服务端权威驱动回合计时器（出牌 `20s`）与 `pending_resolve` 响应计时器（`5s`，同回合递减 `6s → 4s → 3s`，动画缓冲窗口不扣减玩家操作时间）；
   - 三层预算：单窗上限 `5–6s`、每回合响应总预算 `20s`、单局响应总预算 `60s`（超预算自动切本局静音放过）；
   - `allowReconnection(client, 30)` 断线重连窗口，断线期间自动切入 `game-core` 保守托管 AI，重连后立刻下发当前席位脱敏快照恢复牌桌。

---

# 三、`packages/client` 无损整合 Codex 前端（`design/` → 真实可玩客户端）

1. **资产与视觉 100% 承接**：
   - 完整继承 `design/` 的立体剪纸样式体系（`styles.css`）、牌面组件（`cards.js` + 14 张 `.webp` 宫廷/大小王）、物理动效引擎（`motion.js`）、Web Audio 纸艺拟音（`sound.js`）及全部角色/技能 SVG（兼容 Codex `Prompt-3.md` 的 14 角色清单与既有 `la-hire.svg` / `caesar.svg`）。
2. **统一传输抽象（`GameSessionAdapter`）**：
   - 定义干净接口：`connect()`, `dispatch(cmd)`, `subscribe(onSnapshot, onEvents)`, `disconnect()`；
   - **`LocalSessionAdapter`（默认启动模式）**：浏览器本地直连 `packages/game-core` + 内置 AI，无需启动服务端即可一键开玩完整一局；
   - **`ColyseusSessionAdapter`（联机模式）**：通过 `colyseus.js` 连接 `packages/server`（可配置 `VITE_SERVER_URL`），在选角页提供克制的剪纸风格双模切换签（**单机人机** / **联机开房 · 输入房号加入 · AI 补位开局**）。
3. **真实游戏交互替换原型假逻辑**：
   - **完整回合闭环**：玩家出牌或过牌后，由引擎自动推进左右 AI 或联机玩家真实轮转，不再需要靠点击 `PASS` 才触发对手行动；选中非法牌型或压不住桌牌时，禁用/轻晃提示精准纸艺 Toast（如“不是合法牌型”“无法压过桌面牌型”），绝不放行非法出牌。
   - **拉海尔双接可视化**：觉醒计数严格按阵营规则实时同步；触发双接时在受压席位旁弹出清晰的纸艺“需双接 · 1/2 → 2/2”提示，轮到玩家被双接时自动高亮校验可用接牌或炸弹破除提示。
   - **凯撒 `pending_resolve` 响应窗口 UX（零手游弹窗）**：
     - 保持现有立体剪纸大剪刀视觉语言：触发响应窗口时播放 `0.3s` 剪刀就位预备态，桌面牌可点选待削牌并**实时展示削后牌型预览条**（例：`削去 3 张 → 单张 A`），合法时亮起「确认削牌」纸签，旁边始终提供权重清晰的「放过」纸签；
     - 联机/定时模式默认隐藏焦虑读秒，仅在最后 `2s` 亮起珊瑚红脉冲倒计时环；
     - 桌面角落提供克制的纸艺小拨片开关 **`AUTO / ON / OFF`** 控制响应询问频率；
     - 当 AI 凯撒触发 `REACTION_HESITATED` 时，在 AI 席位旁播放 `0.5s` 剪刀微张合 + 短语泡泡（如“暂且放过”）。
   - **隔离原型演示按钮**：原有的 `BOMB DEMO`、`RESULT` 快捷测试工具不再污染正式对局逻辑，可收纳为一个可选的 `?sandbox=1` 调试开关，保证正式单机与联机对局规则绝对严谨。

---

# 四、技术防坑守卫（Do-Not-Break Guards）

1. **TypeScript 严格类型纪律**：全仓库开启 `strict: true` 与 `noUncheckedIndexedAccess: true`，禁止 `any` 与无守卫 `as` 强转；所有跨网络边界输入经 `Zod` 解析。
2. **54 张牌守恒不变量**：任意时刻 `hand[0] + hand[1] + hand[2] + bottom + table + discard === 54` 且无重复牌 ID，严禁洗牌/发牌/剪牌并发时丢牌或重牌。
3. **零硬编码地址与零死锁**：服务端端口与客户端 WS 地址均通过环境变量配置；`pending_resolve` 窗口与 `doubleReceive` 状态在任何断线、超时、炸弹破除或出完手牌路径下绝不卡死回合。
4. **视觉零退化**：整合后 `packages/client` 的页面观感、刀模白边、多层投影、八边形桌布、铃铛声音、各席位筹码、倍率勋章与 14 张宫廷 `.webp` 必须与 `design/` 保持一致，在 `1440×900` 与 `1280×720` 下单屏无滚动条、零重叠遮挡。

---

# 五、自动化测试与实测核验清单（Verification）

交付前必须全部运行通过并核验：
1. **构建与类型检查**：`pnpm -r typecheck` 与 `pnpm -r build` 零错误。
2. **`packages/game-core` Vitest 单元测试套件**（全通过）：
   - 14 种斗地主牌型识别、压制比较与边界反例（含 2/王不可入顺与飞机、四带二非炸弹、王炸最大）；
   - 拉海尔双刃剑计数（农民阵营 13 / 地主 10）、两手递进双接、炸弹一键破除、首手出完直接获胜、双接防死局校验；
   - 凯撒 2 次 / 4 张资源扣减、三条件静默门控、残牌非法截断拦截、`previewCaesarCut` 预览准确性、超时默认放过与终局防复活保护；
   - 视角脱敏断言（`projectStateForSeat` 绝不泄露对手手牌 ID 与响应开关）；
   - 连续跑通 **50 局随机 AI-vs-AI 完整对局压测**：0 死锁、0 异常、每步严格满足 54 张牌守恒。
3. **`packages/server` 联机集成测试**：验证房间创建/加入、非法指令拦截、隐藏手牌隔离、AI 补位完整跑通一局及断线重连恢复。
4. **浏览器端到端实测**：启动 `packages/client`（及 `packages/server`），在真实浏览器中完整体验：
   - **单机模式**：选拉海尔 & 选凯撒各完整打通 `选角 → 发牌 → 叫地主 → 底牌揭晓 → 多回合出牌/过牌 → 技能触发（双接 / 响应窗口削炸弹并实时预览）→ 胜负筹码结算 → 再来一局`；
   - **联机模式**：创建房间并用 AI 补齐（或双标签页互加房号）跑通完整联机同步；
   - 控制台 0 报错、0 破图、0 布局回归。
