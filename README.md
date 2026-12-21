<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/hero.svg" />
  <img alt="Skill-Poker-Cards — 技能斗地主立体剪纸海报" src=".github/assets/hero.svg" width="100%" />
</picture>

<p>
  <a href="https://skill-poker-cards.vercel.app"><img alt="在线试玩" src="https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E8%AF%95%E7%8E%A9-Play%20Live-E14E3B?style=flat-square&labelColor=24292F" /></a>
  <a href="https://ddndles.github.io/Skill-Poker-Cards/"><img alt="GitHub Pages" src="https://img.shields.io/badge/GitHub%20Pages-Live-294E8F?style=flat-square&labelColor=24292F&logo=githubpages&logoColor=white" /></a>
  <a href="#14-位巴黎角色全图鉴"><img alt="14 位巴黎正典角色" src="https://img.shields.io/badge/Heroes-14%20%E4%BD%8D%E5%8F%AF%E7%8E%A9-294E8F?style=flat-square&labelColor=24292F" /></a>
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
  <a href="#游戏玩法介绍">♠ 01 游戏玩法介绍</a> &nbsp;&nbsp;
  <a href="#14-位巴黎角色全图鉴">♥ 02 14 位巴黎角色</a> &nbsp;&nbsp;
  <a href="#立即开玩与本地运行">♦ 03 立即开玩</a> &nbsp;&nbsp;
  <a href="#架构与视听工艺">♣ 04 架构与视听工艺</a> &nbsp;&nbsp;
  <a href="#仓库与版权声明">★ 05 仓库与版权声明</a>
</p>
</div>

**Skill-Poker-Cards（技能斗地主）** 是一款在传统 54 张三人斗地主基础上加入**角色技能与出牌后响应机制**的网页卡牌游戏。牌桌上的 14 位角色全部取自法国巴黎标准扑克历史人物（*Portrait de Paris*，12 张宫廷牌加大小王），每位角色都有一套会改写牌局规则的技能——比如在别人刚出完顺子时直接剪掉其中两张、中途把牌面大小倒转成 `3` 最大、明牌虚报炸弹等对方质疑，或者在牌桌上临时修改顺子和连对的成牌规则。

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/highlights-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/highlights.svg" />
  <img alt="技能斗地主核心特色" src=".github/assets/highlights.svg" width="100%" />
</picture>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img alt="立体剪纸主菜单实景" src=".github/assets/preview-home.png" width="100%" /><br/>
      <sub><b>主菜单</b> · 立体剪纸风格 · 标准模式 5/10/20 轮 · 每日筹码与角色图鉴</sub>
    </td>
    <td width="50%" align="center">
      <img alt="八角蓝绒立体剪纸牌桌实景" src=".github/assets/preview-table.png" width="100%" /><br/>
      <sub><b>实机牌桌</b> · 纸艺立牌 · 每席位独立倒计时闹钟 · 牌型与技能动效</sub>
    </td>
  </tr>
</table>

> **设计原则**：游戏没有数值养成，所有角色按轮次公平随机三选一；人物和花色设定以法国巴黎标准牌型为准（四王、四后、四侍从与双王）；绝大多数技能都带有**双刃剑限制**，用错时机同样可能影响自己或队友。详见 [TECH_STACK.md](TECH_STACK.md) 与 [巴黎扑克历史考据](research/poker-lore.md)。

<img alt="01 GAMEPLAY" src=".github/assets/route-01.svg" width="100%" />

## 游戏玩法介绍

### 一局的基本流程

1. **三选一选角（30 秒）**：每一轮开局，三位玩家各自从 3 个随机角色中选出 1 位上场（允许撞角色，场上可以同时出现两位凯撒或两位奥吉尔）。
2. **三席亮牌确认**：选完后公开三人的角色和技能说明，三人全部点确认后发牌，开局前就能针对对手技能做预判。
3. **同步叫分抢地主（`0–6×`）与全场加倍**：不拼手速，三人同时在 `不叫` 到 `6×` 之间出价。若最高分出现平票，平票者立即进入复选，且**复选倍率与首轮相乘叠加**。地主收下 3 张底牌后，三方各自选择的加倍倍率全部乘入同一个**全局总倍率**（例如三人分别选 `4× / 2× / 1×`，则全局加倍 `8×`）。
4. **技能交互与逐张结算**：除常规斗地主 14 种牌型外，部分技能支持出牌后的响应打断（如凯撒 10 秒削牌、黑王明牌质疑）。结算采用全局总倍率零和计分：**地主胜时，两位农民各扣自己剩牌数 × 全局总倍率；地主败时，地主每张剩牌按 2 × 全局总倍率扣分，并平均分给两位农民**（每人获得地主剩牌数 × 全局总倍率）。

### 几种很有意思的局内博弈

| 机制 | 代表角色 | 牌桌上可以怎么玩 |
| :--- | :---: | :--- |
| **出牌后现场剪牌** | **♦K 凯撒** | 对手打出长顺子、飞机或大三带时，凯撒在 10 秒窗口里直接点击桌牌剪掉 1–2 张，把牌型改写成更容易压制或己方能接住的形态（剩余牌须仍合法）。 |
| **随时逆转牌面大小** | **♠J 奥吉尔** | 手里一堆 3、4、5 也可以留着打——奥吉尔任意时刻发动「逆转革命」，普通牌瞬间变成 **3 最大、2 最小**；等手牌结构变化后还能再用第 2 次切回正常顺序。 |
| **明牌虚报与质疑** | **小王 黑王** | 黑王把 1–5 张牌直接亮成自己宣言的合法牌型（可以是真的，也可以是骗人的）。对手点放行就照牌型接牌；点质疑如果抓包成功，黑王要把这手和上一手全收回去，抓错了质疑者本墩禁出。 |
| **敌友不分的强制双接** | **♥J 拉海尔** | 觉醒后，拉海尔每次出牌都会要求紧接着接牌的人连续压两手（炸弹/王炸可一手破掉）。规则不区分阵营，如果顺位在前的队友来接牌也一样要交两手。 |
| **隔一格的跳阶连牌** | **♠K 大卫** | 别人打顺子和连对必须点数紧挨着，大卫可以把间隔为 2 的牌连起来出，比如 `33-55-77`、`3-5-7-9-J`、`333-555`，常规合法牌型也照常保留。 |
| **场上改写全局规则** | **♥K 查理** | 开局从三条备选敕令中挑一条刻在桌上，之后轮到自己出牌时还能改 3 次：4 张成顺（可带 2）、2 连对可出、出 K 跳过下家、5 张以上非炸弹长牌翻倍。规则对三个人同时生效。 |

### 标准模式与本机存档

- 在首页可选 **5、10 或 20 轮**，点击「标准模式」切换 **单机人机**（内置针对各角色训练的策略 AI）或 **多人联机**（6 位房号好友房 / 同轮数快速匹配）。
- 本机账号初始带 **1,000 筹码**，每天按本地日期签到可领 **+1,000 筹码**；筹码归零或变负后依然可以继续对局。打完一整场后，可在「对局记录」查看每轮的角色、阵营、胜负和筹码变化（存档保存在当前浏览器的 IndexedDB）。

<img alt="02 14 PARIS HEROES" src=".github/assets/route-02.svg" width="100%" />

## 14 位巴黎角色全图鉴

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/cast-lineup-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/cast-lineup.svg" />
  <img alt="全员 14 位巴黎标准扑克角色立体剪纸立牌" src=".github/assets/cast-lineup.svg" width="100%" />
</picture>
</p>

> 14 位角色均已实装完整技能逻辑、`400×600` 立体剪纸全身立牌、专属真实乐器音效、全屏技能动效与角色策略 AI，进入对局即可体验。

| 牌面 | 角色 | 技能名 | 类型 | 规则说明（含双刃剑限制） | 设定档案 |
| :-: | :--- | :--- | :-: | :--- | :---: |
| **♠K** | **大卫 · David** | **竖琴跳音** | 被动 | 顺子、连对、飞机均支持公差为 2 的跳阶打法（如 `33-55-77`、`3-5-7-9-J`），同时保留全部常规合法牌型 | [david.md](characters/david.md) |
| **♥K** | **查理 · Charles** | **律法雕刻** | 主动 | 开局 3 选 1 钦定全局敕令，轮到自己出牌时可改敕 3 次（4 张成顺含 2 / 2 连对 / 出 K 封下家 / 长牌 ×2） | [charles.md](characters/charles.md) |
| **♦K** | **凯撒 · Caesar** | **分而治之** | 主动打断 | 每局 2 次、共 4 张削牌额度：10 秒响应窗口内直接点击桌牌剪去改写牌型（余牌须保持合法） | [caesar.md](characters/caesar.md) |
| **♣K** | **亚历山大 · Alexandre** | **圣数斩墩** | 被动 | 每局至多 2 次：打出面值和为 3 的倍数（A=1，不含王）或含 8 的合法牌型，立刻清桌并自由领出（下首禁出单张） | [alexandre.md](characters/alexandre.md) |
| **♠Q** | **帕拉斯 · Pallas** | **智计伏兵** | 主动 | 开局暗置最多 2 张陷阱牌；任何人（含队友）压住含陷阱的牌时，出牌权直接归帕拉斯所有 | [pallas.md](characters/pallas.md) |
| **♥Q** | **朱迪斯 · Judith** | **带刺蔷薇** | 被动 | 每局 3 次：被高出 ≥4 阶的大牌或炸弹压死时，二选一：①随机抽走对手 1 张手牌；②从手牌弃 1 张塞给对手 | [judith.md](characters/judith.md) |
| **♦Q** | **拉结 · Rachel** | **剪纸拼贴** | 主动 | 先手发动（每局 2 次）：随机预览 3 张牌，任选 `0/1/2/3` 张拿走（可全不要），拿走的牌须本手全打出 | [rachel.md](characters/rachel.md) |
| **♣Q** | **阿金尼 · Argine** | **密文重铸** | 被动觉醒 | 开局从手牌已有牌型/单牌中指定觉醒任务；完成后获 6 次重铸，每次出牌复制 1 张已有字母牌（J/Q/K/A）入手 | [argine.md](characters/argine.md) |
| **♠J** | **奥吉尔 · Ogier** | **逆转革命** | 主动 | 每局 2 次、任意时刻可发动：全局普通牌大小倒转（**3 最大、2 最小**，双王不变），再次发动切回正常秩序 | [ogier.md](characters/ogier.md) |
| **♥J** | **拉海尔 · La Hire** | **狂热冲锋** | 被动觉醒 | 农民累计出 13 张 / 地主 10 张觉醒；觉醒后出牌强制接牌者连打两手压制（不限敌友，炸弹/王炸可破） | [la-hire.md](characters/la-hire.md) |
| **♦J** | **赫克托 · Hector** | **焚稿升阶** | 主动 | 每局 2 次：出牌时额外明牌弃 1–2 张废牌，每张令本次主牌虚拟点数 `+2`（上限 2），同时暴露弃牌信息 | [hector.md](characters/hector.md) |
| **♣J** | **兰斯洛特 · Lancelot** | **纹章同色** | 被动觉醒 | 无限次被动：出过红牌与黑牌后觉醒；觉醒后每次出牌，接牌者（非炸弹）必须匹配相同色型（全红 / 全黑 / 红黑混） | [lancelot.md](characters/lancelot.md) |
| **大王** | **红王 · Red Joker** | **百变小丑** | 主动 | 每局 2 次：出牌时将手里 1 张普通牌伪装成任意普通点数（3–2），用来凑顺子/连对/飞机/三带（不可伪装炸弹） | [joker-red.md](characters/joker-red.md) |
| **小王** | **黑王 · Black Joker** | **薛定谔的明牌** | 主动 | 每局 2 次：打出 1–5 张牌并以所宣言合法牌型明牌示众（真假随意），对手放行或质疑——抓包倒收两手，错疑当墩禁出 | [joker-black.md](characters/joker-black.md) |

<img alt="03 PLAY & QUICK START" src=".github/assets/route-03.svg" width="100%" />

## 立即开玩与本地运行

### 方式一：打开浏览器直接玩

直接访问线上地址 **[skill-poker-cards.vercel.app](https://skill-poker-cards.vercel.app)** 或 GitHub Pages 镜像 **[ddndles.github.io/Skill-Poker-Cards](https://ddndles.github.io/Skill-Poker-Cards/)**：
- 默认进入单机人机模式，无需注册即可开局；也可以在主菜单切换到多人联机建房或匹配。
- 手机打开默认适配横屏牌桌布局。

### 方式二：本地拉取运行

| 环境要求 | 最低版本 | 说明 |
| :--- | :--- | :--- |
| **Node.js** | `>= 20` | 运行服务端、Vite 构建与 Vitest 测试 |
| **pnpm** | `>= 10` | 管理 Monorepo Workspace（仓库锁定 `pnpm@11.18.0`） |

```bash
# 1. 安装依赖
pnpm install

# 2. 启动前端（单机人机无需启动服务端即可完整游玩）
pnpm dev:client

# 3. 如需体验本地联机房间，另开终端启动 Colyseus 权威服务端（默认端口 2567）
pnpm dev:server

# 4. 局域网联机一键启动
pnpm lan
```

```bash
# 常用开发与验证脚本
pnpm --filter @skill-poker/game-core build   # 构建共享规则内核
pnpm typecheck                                # 全仓库 TypeScript 类型检查
pnpm test                                     # 运行单测与联机集成测试
pnpm build                                    # 构建全部 workspace 包
```

<img alt="04 ARCHITECTURE & CRAFT" src=".github/assets/route-04.svg" width="100%" />

## 架构与视听工艺

### 三层工程结构

| 层级 | 目录 | 职责 |
| :--- | :--- | :--- |
| **共享规则内核** | `packages/game-core` | 纯 TS 54 张牌确定性引擎：14 种斗地主牌型、14 位角色 7 钩子技能状态机、`pending_resolve` 响应打断、`Zod` 指令校验、视角脱敏投影与强化学习角色策略 AI |
| **权威联机后端** | `packages/server` | `Node.js` + `Colyseus 0.16` 权威房间：6 位房号开房 / 同轮数快速匹配、AI 补位、隐藏手牌隔离、30s 回合与 10s 凯撒削牌计时、断线重连 |
| **立体剪纸前端** | `packages/client` | 5 色 Pantone 剪纸界面、弹簧卡牌动效、技能切入动画（支持 `1× / 2×` 调速）、109 轨实录乐器与纸张拟音、手机横屏适配 |

### 美术与声音细节

- **5 色立体剪纸**：整套界面围绕制图网格底纸（`#F6F7F5`）、卡纸白（`#FDFDFB`）、皇家蓝（`#294E8F`）、朱红（`#E14E3B`）与鼠尾草绿（`#A4C9B8`）展开，配合白边贴纸与多层纸片投影。
- **实录拟音与乐器采样**：发牌、划牌、出牌全部使用真实纸张拟音；各角色技能配以对应真实乐器采样；炸弹、飞机、顺子与角色发动均有独立牌桌及全屏特效，且可在右上角切换技能动画速度（`1× / 2×`）。

<img alt="05 REPO & COPYRIGHT" src=".github/assets/route-05.svg" width="100%" />

## 仓库与版权声明

- **反作弊视角隔离**：`projectStateForSeat()` 在服务端网络边界与 AI 决策边界剔除他家手牌、暗置陷阱与响应开关，防止客户端透视和 AI 读心。
- **测试与对抗压测**：全仓库 **62/62 项自动化测试通过**（`game-core` 47 + `client` 10 + `server` 5），配合 **364 组异角三人局 + 42 组镜像三人局 Fuzz 压测**，校验 54 张牌守恒与零死锁。
- **自动部署**：推送 `main` 后通过 GitHub Actions 自动执行类型检查、测试与构建，并同步部署前端至 Vercel、GitHub Pages 及联机服务端。

```text
Skill-Poker-Cards/
├── .github/
│   ├── assets/                 # 立体剪纸 Hero、亮点卡、14 角色图鉴、花色轨道 SVG 与实机截图
│   ├── i18n/                   # 英文镜像文档 README.en.md
│   └── workflows/              # CI 验证与前后端自动部署流水线
├── packages/
│   ├── game-core/              # 纯 TS 规则引擎、14 角色技能系统、强化学习 AI 与 Vitest 套件
│   ├── server/                 # Colyseus 权威联机服务端与集成测试
│   └── client/                 # Vite + TS 立体剪纸前端、弹簧物理、动效与 109 轨实录音效
├── design/                     # 立体剪纸视觉原型、14 位 400×600 角色 SVG 与宫廷牌插画
├── characters/                 # 全员 14 位巴黎角色设定档案
├── research/                   # 竞品交互调研与法国巴黎扑克历史考据
├── scripts/                    # README 立体剪纸 SVG 生成脚本与局域网启动脚本
└── package.json                # pnpm Workspace 根配置与统一脚本
```

### 版权与开源边界

- **美术资源保留全部版权（All Rights Reserved）**：本项目中全部原创及定制美术资产——包括但不限于 14 位巴黎角色立体剪纸立牌、宫廷牌面插画、UI 贴图、图标、牌桌视觉元素及 README 矢量海报（`design/`、`packages/client/public/assets/`、`.github/assets/` 等）——**均保留全部版权**。未经作者明确书面许可，禁止商用、二次分发、提取复用到其他项目或用于生成式模型训练。
- **音效与音频资产保留全部版权（All Rights Reserved）**：本项目中全部游戏音效与音频成品（含自制、编排、混音与二次加工后的 `.ogg` / `.wav` 等音频资产）**均保留全部版权**。未经作者书面许可，禁止提取、二次分发或商业使用；其中采用的第三方 CC0 原始录音素材各自仍遵循其原 CC0 协议。
- **闭源组件说明**：作者自用的本地导演台与视频录制工具**不开源**，不包含在公开版本范围内。
- **联系与授权**：如需交流、合作或素材授权，请联系 `zzl_stella05@mail.ustc.edu.cn`。

<details>
<summary><strong>参考文档与重新生成 README 矢量图</strong></summary>

- **文档与考据**：[TECH_STACK.md](TECH_STACK.md) · [竞品与交互调研](research/gameplay-competitors.md) · [巴黎扑克历史考据](research/poker-lore.md)
- **重新生成矢量美术**：README 中的深浅双色 Hero、特色卡片、14 角色全员图鉴与花色分割线均由 [`scripts/generate_readme_art.py`](scripts/generate_readme_art.py) 读取游戏内真实角色 SVG 并通过 `fontTools` 轮廓化生成。运行 `python scripts/generate_readme_art.py` 即可重新生成。

</details>
