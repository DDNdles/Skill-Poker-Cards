<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/hero.svg" />
  <img alt="Skill-Poker-Cards — 技能斗地主立体剪纸海报" src=".github/assets/hero.svg" width="100%" />
</picture>

<p>
  <a href="https://skill-poker-cards.vercel.app"><img alt="在线试玩" src="https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E5%85%8D%E8%B4%B9%E8%AF%95%E7%8E%A9-Play%20Live-E14E3B?style=flat-square&labelColor=24292F" /></a>
  <a href="#14-位巴黎角色全图鉴"><img alt="14 位巴黎正典角色" src="https://img.shields.io/badge/Heroes-14%20%E5%85%A8%E5%AE%9E%E8%A3%85-294E8F?style=flat-square&labelColor=24292F" /></a>
  <a href="package.json"><img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-294E8F?style=flat-square&labelColor=24292F&logo=typescript&logoColor=white" /></a>
  <a href="packages/server/package.json"><img alt="Colyseus 联机" src="https://img.shields.io/badge/Colyseus-0.16-294E8F?style=flat-square&labelColor=24292F" /></a>
  <a href="packages/game-core/package.json"><img alt="62/62 测试通过" src="https://img.shields.io/badge/tests-62%2F62%20passing-294E8F?style=flat-square&labelColor=24292F&logo=vitest&logoColor=white" /></a>
  <a href="research/poker-lore.md"><img alt="Portrait de Paris" src="https://img.shields.io/badge/canon-Portrait%20de%20Paris-294E8F?style=flat-square&labelColor=24292F" /></a>
</p>

<p>
  <strong>简体中文</strong> ·
  <a href=".github/i18n/README.en.md">English</a>
</p>

<p>
  <a href="#这游戏有多好玩">♠ 01 这游戏有多好玩</a> &nbsp;&nbsp;
  <a href="#14-位巴黎角色全图鉴">♥ 02 14 位巴黎角色</a> &nbsp;&nbsp;
  <a href="#立即开玩与本地运行">♦ 03 立即开玩</a> &nbsp;&nbsp;
  <a href="#联机架构与-ai-导播台">♣ 04 联机与 AI 导播台</a> &nbsp;&nbsp;
  <a href="#工程保障与仓库结构">★ 05 工程与仓库</a>
</p>
</div>

**Skill-Poker-Cards（技能斗地主）** 把最熟悉的 54 张三人斗地主，改造成了一场**每回合都能反转翻盘的立体剪纸心理战**！全员 **14 位法国巴黎标准扑克历史人物（*Portrait de Paris*）** 各自携带绝不雷同的双刃剑技能登场：有人能现场拿剪刀剪碎对手刚甩出的顺子，有人能一键反转牌面大小让「3」称王，有人敢明牌大喊「炸弹」逼你赌真假，也有人靠「强迫敌友全员双接」把牌桌搅成高能喜剧现场。

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/highlights-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/highlights.svg" />
  <img alt="技能斗地主四大核心亮点" src=".github/assets/highlights.svg" width="100%" />
</picture>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img alt="立体剪纸主菜单实景" src=".github/assets/preview-home.png" width="100%" /><br/>
      <sub><b>手作立体剪纸首页</b> · 标准模式 5/10/20 轮 · 每日签到筹码与图鉴</sub>
    </td>
    <td width="50%" align="center">
      <img alt="八角蓝绒立体剪纸牌桌实景" src=".github/assets/preview-table.png" width="100%" /><br/>
      <sub><b>实机八角蓝绒牌桌</b> · 纸艺立牌 · 独立剪纸闹钟 · P5 风格技能切入</sub>
    </td>
  </tr>
</table>

> **设计信条与文化考据**：零数值养成、零抽卡氪金，所有角色公平随机三选一登场；视觉与人物严格锚定法国巴黎标准牌型（四王、四后、四侍从、双王，拒绝伪史附会）；每个技能都刻意保留**双刃剑博弈**——用得好惊天翻盘，用得莽当场坑惨自己或队友。详见 [TECH_STACK.md](TECH_STACK.md) 与 [巴黎扑克历史考据](research/poker-lore.md)。

<img alt="01 WHY IT'S FUN" src=".github/assets/route-01.svg" width="100%" />

## 这游戏有多好玩

### 一把就能笑出声的 6 大高能名场面

| 场面 | 主角 | 牌桌发生了什么 |
| :--- | :---: | :--- |
| **「你这顺子我给剪了」** | **♦K 凯撒** | 对手刚甩出一条 7 张大顺子准备清手，凯撒在 10 秒响应窗口内直接**点选桌牌咔嚓剪掉两张**，顺子瞬间改写成普通牌型，下一家轻松接管牌权。 |
| **「满手烂牌？发动革命！」** | **♠J 奥吉尔** | 起手一堆 3、4、5 绝望等死？奥吉尔**任意时刻**一声令下「逆转革命」——普通牌大小彻底倒转，**3 瞬间称王、2 沦为垫底**，满手大牌的对手当场傻眼。 |
| **「四张牌，我说是炸弹你信吗？」** | **小王 黑王** | 黑王直接把 1–5 张牌以宣言牌型**明牌示众**——真假随心！对手必须在放行与质疑间二选一：抓包成功黑王倒吞两手牌，质疑翻车则质疑者本墩直接禁出。 |
| **「队友你也给我连出两手！」** | **♥J 拉海尔** | 觉醒后拉海尔的每次出牌，后续接牌者都必须**连续交出两手压制牌**（炸弹/王炸可破）——哪怕顺位在前的队友也逃不掉，真正的高风险狂热冲锋。 |
| **「顺子还能隔着打？」** | **♠K 大卫** | 别人打连对要 `33-44-55`，大卫直接弹出竖琴跳音 **`33-55-77`**、**`3-5-7-9-J`**、**`333-555`**，全手断档牌全能连成丝滑长链！ |
| **「不好意思，牌桌规矩我说了算」** | **♥K 查理** | 开局先刻一条王权敕令在桌上，轮到自己还能改写 3 次规则：**4 张成顺（还能带 2）**、**2 连对可出**、**出 K 封锁下家**、**长牌倍率 ×2**——全场局势随敕令瞬间改道。 |

### 一轮到底，步步紧绷的对局节奏

1. **每轮 30 秒盲选三选一**：开局系统为每位玩家随机发 3 位历史角色（角色可重复，甚至能上演「双凯撒互剪」或「三奥吉尔反复革命」），30 秒内选定出战人选。
2. **三人亮牌预判**：全员选定后展示三席角色与技能档案，3 人全部确认即刻发牌，让你有充足时间提前盘算怎么防伏兵、怎么骗质疑。
3. **同频 `0–6×` 抢地主 + 加倍**：不拼手速，三人同步出价（`不叫` 到 `6×`）；最高价平票立即触发复选，**复选倍率相乘叠加**！拿到 3 张底牌后还可选择 `不加倍 / 加倍 / 超级加倍`。
4. **逐张余牌零和结算**：胜负结算时**对手手里每多留一张牌都按当前总倍率计入筹码**——哪怕残局已经注定落败，拼命多甩两张牌也能少亏一大笔，绝无垃圾时间！

### 标准模式 · 每日筹码与战绩

- 在首页自由选择 **5、10 或 20 轮** 标准赛制，支持一键切换 **单机人机**（内置强化学习训练的角色专属策略 AI）与 **多人联机**（6 位房号开黑或同轮数快速匹配）。
- 本机账号开局自带 **1,000 筹码**，每天按当地日期签到可领 **+1,000 筹码**（零筹码或负筹码也能继续爽玩，绝不卡局）。打满轮数后在「对局记录」里可逐轮复盘角色、阵营、胜负与筹码曲线。

<img alt="02 14 PARIS HEROES" src=".github/assets/route-02.svg" width="100%" />

## 14 位巴黎角色全图鉴

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/cast-lineup-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/cast-lineup.svg" />
  <img alt="全员 14 位巴黎标准扑克角色立体剪纸立牌" src=".github/assets/cast-lineup.svg" width="100%" />
</picture>
</p>

> 全员 14 位角色均已完成 `400×600` 立体剪纸全身立牌、专属真实乐器音效、P5 风格全屏技能切入动效与强化学习 AI 策略适配，**全部开放可玩**。

| 牌面 | 角色 | 绝技 | 类型 | 核心机制（含双刃剑博弈） | 设定档案 |
| :-: | :--- | :--- | :-: | :--- | :---: |
| **♠K** | **大卫 · David** | **竖琴跳音** | 被动 | 所有顺子、连对、飞机均支持公差为 2 的「隔一格」跳阶打法（如 `33-55-77`、`3-5-7-9-J`），同时保留全部常规牌型 | [david.md](characters/david.md) |
| **♥K** | **查理 · Charles** | **律法雕刻** | 主动 | 开局 3 选 1 钦定全局敕令刻桌，轮到自己可再改敕 3 次（4 张成顺含 2 / 2 连对 / 出 K 封下家 / 长牌 ×2） | [charles.md](characters/charles.md) |
| **♦K** | **凯撒 · Caesar** | **分而治之** | 主动打断 | 每局 2 次、共 4 张削牌额度：10 秒响应窗口内直接点击桌牌剪去改写牌型（余牌须保持合法） | [caesar.md](characters/caesar.md) |
| **♣K** | **亚历山大 · Alexandre** | **圣数斩墩** | 被动 | 每局至多 2 次：打出点数和为 3 的倍数（A=1，不含王）或含 8 的合法牌型，立刻清桌并自由领出（下首禁出单张） | [alexandre.md](characters/alexandre.md) |
| **♠Q** | **帕拉斯 · Pallas** | **智计伏兵** | 主动 | 开局暗置最多 2 张陷阱牌；任何人（含队友）压住含陷阱的牌时，出牌权直接归帕拉斯所有 | [pallas.md](characters/pallas.md) |
| **♥Q** | **朱迪斯 · Judith** | **带刺蔷薇** | 被动 | 每局 3 次：被高出 ≥4 阶的大牌或炸弹强压时，二选一：①随机抽走对手 1 张手牌；②从手牌弃 1 张塞给对手 | [judith.md](characters/judith.md) |
| **♦Q** | **拉结 · Rachel** | **剪纸拼贴** | 主动 | 先手发动（每局 2 次）：凭空预览 3 张随机牌，任选 `0/1/2/3` 张拿走（可全不要），拿走的牌须本手全打出 | [rachel.md](characters/rachel.md) |
| **♣Q** | **阿金尼 · Argine** | **密文重铸** | 被动觉醒 | 开局从手牌已有牌型/单牌中指定觉醒任务；完成后获 6 次重铸，每次出牌复制 1 张已有字母牌（J/Q/K/A）入手 | [argine.md](characters/argine.md) |
| **♠J** | **奥吉尔 · Ogier** | **逆转革命** | 主动 | 每局 2 次、任意时刻可发动：全局普通牌大小瞬间倒转（**3 最大、2 最小**，双王不变），再次发动切回原秩序 | [ogier.md](characters/ogier.md) |
| **♥J** | **拉海尔 · La Hire** | **狂热冲锋** | 被动觉醒 | 农民累计出 13 张 / 地主 10 张觉醒；觉醒后出牌强制接牌者连打两手压制（不限敌友，炸弹/王炸可破） | [la-hire.md](characters/la-hire.md) |
| **♦J** | **赫克托 · Hector** | **焚稿升阶** | 主动 | 每局 2 次：出牌时额外明牌弃 1–2 张废牌，每张令本次主牌虚拟点数 `+2`（上限 2），同时暴露弃牌信息 | [hector.md](characters/hector.md) |
| **♣J** | **兰斯洛特 · Lancelot** | **纹章同色** | 被动觉醒 | 无限次被动：出过红牌与黑牌后觉醒；觉醒后每次出牌，接牌者（非炸弹）必须匹配相同色型（全红 / 全黑 / 红黑混） | [lancelot.md](characters/lancelot.md) |
| **大王** | **红王 · Red Joker** | **百变小丑** | 主动 | 每局 2 次：出牌时将手里 1 张普通牌伪装成任意普通点数（3–2），精准补齐顺子/连对/飞机/三带（不可伪装炸弹） | [joker-red.md](characters/joker-red.md) |
| **小王** | **黑王 · Black Joker** | **薛定谔的明牌** | 主动 | 每局 2 次：打出 1–5 张牌并以所宣言合法牌型明牌示众（真假随意），对手放行或质疑——抓包倒收两手，错疑当墩禁出 | [joker-black.md](characters/joker-black.md) |

<img alt="03 PLAY & QUICK START" src=".github/assets/route-03.svg" width="100%" />

## 立即开玩与本地运行

### 方式一：打开浏览器直接开玩（推荐）

直接访问线上站点 **[skill-poker-cards.vercel.app](https://skill-poker-cards.vercel.app)**：
- 桌面浏览器点开即玩，默认单机人机零延迟开局，也可切换多人联机建房开黑。
- **手机端自动横屏适配**，竖屏打开即自动转为清晰牌桌视角，躺着也能随时来一把。

### 方式二：本地拉取运行（支持局域网开黑）

| 环境要求 | 最低版本 | 说明 |
| :--- | :--- | :--- |
| **Node.js** | `>= 20` | 运行服务端、Vite 构建与 Vitest 测试 |
| **pnpm** | `>= 10` | 管理 Monorepo Workspace（仓库锁定 `pnpm@11.18.0`） |

```bash
# 1. 克隆并安装依赖
pnpm install

# 2. 启动立体剪纸前端（单机人机开箱即玩，无需后端）
pnpm dev:client

# 3. 如需本地联机房间，另开终端启动 Colyseus 权威服务端（默认端口 2567）
pnpm dev:server

# 4. 校园网 / 宿舍局域网一键联机启动
pnpm lan
```

```bash
# 常用工程校验命令
pnpm --filter @skill-poker/game-core build   # 构建共享规则内核
pnpm typecheck                                # 全仓库严格 TypeScript 检查
pnpm test                                     # 运行全部单测与联机集成测试
pnpm build                                    # 构建全部 workspace 包
```

<img alt="04 ONLINE & AI STUDIO" src=".github/assets/route-04.svg" width="100%" />

## 联机架构与 AI 导播台

### 四层工程架构

| 层级 | 目录 | 核心能力 |
| :--- | :--- | :--- |
| **共享规则内核** | `packages/game-core` | 纯 TS 54 张牌确定性引擎：14 种斗地主牌型、全 14 角色 7 钩子技能状态机、`pending_resolve` 响应打断、`Zod` 指令校验、视角脱敏投影与强化学习角色策略 AI |
| **权威联机后端** | `packages/server` | `Node.js` + `Colyseus 0.16` 权威房间：6 位房号开房 / 同轮数快速匹配、AI 补位、隐藏手牌绝对隔离、30s 回合与 10s 凯撒剪牌防拖延计时、断线重连 |
| **立体剪纸前端** | `packages/client` | 5 色 Pantone 剪纸 UI、弹簧卡牌物理引擎、P5 张力全屏特效（`1×/2×` 技能倍速）、109 轨纯实录乐器与纸张拟音（CC0 商用安全）、手机自动横屏 |
| **本地大模型导播台** | `video/` | 零 API Key 本地 `stdio` MCP 协议对战主机 + 上帝视角三家明牌观战室 + 60fps 1080p 带原声音轨一键 MP4 导出器，与主游戏代码单源同步 |

### 手作视听体验细节

- **5 色 Pantone 立体剪纸工艺**：整套界面基于 `#F6F7F5` 制图网格底纸、`#FDFDFB` 纸卡、`#294E8F` 皇家蓝绒、`#E14E3B` 朱红火漆与 `#A4C9B8` 鼠尾草薄荷色，模拟真实手工贴纸白边与多层纸片投影。
- **P5 风格动效 × 纯实录拟音**：顺子扫桌、炸弹震屏、飞机破空与 14 位角色专属全屏技能切入（支持右上角 `1× / 2×` 自由调速）；全面淘汰刺耳电音，牌面滑动与发牌采用真实纸张拟音，角色技能由真实交响乐器采样渲染。

### 本地大模型 MCP 对战 & 录播台（`video/`）

想看 **Gemini、GPT、Claude、DeepSeek** 坐在一张牌桌上互相心理博弈、现场剪牌、明牌诈唬吗？仓库内置纯本地 **`video/` 导播套件**：
- **零 API Key、完全公平**：通过标准本地 `stdio` MCP 暴露与人类完全一致的文字牌面与按键操作，AI 只能看到自己的手牌与纯文字技能描述，且不限时深度思考。
- **一键出片**：内置上帝视角明牌导播台、模型内心独白字幕编辑、精彩集锦打点与 1080p/60fps 音画同步 MP4 导出。详见 [video/README.md](video/README.md)。

<img alt="05 TECH & REPOSITORY" src=".github/assets/route-05.svg" width="100%" />

## 工程保障与仓库结构

- **反作弊视角隔离**：`projectStateForSeat()` 在服务端网络边界与 AI 决策边界强制剔除他家手牌、暗置陷阱与响应开关，杜绝客户端透视与 AI 读心。
- **全绿测试与组合对抗压测**：全仓库 **62/62 自动化测试通过**（`game-core` 47 + `client` 10 + `server` 5），配合 **364 组异角三人局 + 42 组镜像三人局对抗 Fuzz 压测**，严格校验 54 张牌守恒与零死锁。
- **自动化部署流水线**：推送 `main` 后通过 GitHub Actions 自动执行类型检查、全套测试与构建，并同步部署前端至 Vercel、权威联机服至云服务器。

```text
Skill-Poker-Cards/
├── .github/
│   ├── assets/                 # 立体剪纸 Hero、亮点卡、14 角色图鉴与花色轨道 SVG + 实机截图
│   ├── i18n/                   # 英文镜像文档 README.en.md
│   └── workflows/              # CI 验证、Vercel 与联机服务端自动部署流水线
├── packages/
│   ├── game-core/              # 纯 TS 规则引擎、14 角色技能系统、强化学习 AI 与 Vitest 套件
│   ├── server/                 # Colyseus 权威联机服务端与集成测试
│   └── client/                 # Vite + TS 立体剪纸前端、弹簧物理、P5 动效与 109 轨实录音效
├── video/                      # 本地零 API Key 大模型 MCP 对战主机、上帝视角导播台与 MP4 导出
├── design/                     # 立体剪纸视觉系统、14 位 400×600 角色 SVG 与宫廷牌插画
├── characters/                 # 全员 14 位巴黎角色完整设定档案
├── research/                   # 竞品交互调研与法国巴黎扑克历史考据
├── scripts/                    # 立体剪纸 README 美术生成器、局域网启动脚本等工具
└── package.json                # pnpm Workspace 根配置与统一脚本
```

<details>
<summary><strong>参考文档与重新生成 README 立体剪纸矢量图</strong></summary>

- **设计 & 考据文档**：[TECH_STACK.md](TECH_STACK.md) · [竞品与交互调研](research/gameplay-competitors.md) · [巴黎扑克历史考据](research/poker-lore.md) · [本地导播台说明](video/README.md)
- **可复现美术生成**：本 README 的全部深浅双色立体剪纸 Hero、亮点卡、14 角色全员立牌图鉴与花色轨道分割线，均由 [`scripts/generate_readme_art.py`](scripts/generate_readme_art.py) 直接读取游戏内真实角色矢量并经 `fontTools` 100% 轮廓化生成（零 `<text>` 跨平台零偏移）。运行 `python scripts/generate_readme_art.py` 即可一键重新生成。

</details>
