<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/hero.svg" />
  <img alt="Skill-Poker-Cards" src=".github/assets/hero.svg" width="100%" />
</picture>
<p>
  <a href="package.json"><img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-3A7BE0?style=flat-square&labelColor=24292F&logo=typescript&logoColor=white" /></a>
  <a href="pnpm-workspace.yaml"><img alt="pnpm Workspace" src="https://img.shields.io/badge/pnpm-Monorepo-3A7BE0?style=flat-square&labelColor=24292F&logo=pnpm&logoColor=white" /></a>
  <a href="packages/server/package.json"><img alt="Colyseus Multiplayer" src="https://img.shields.io/badge/Colyseus-0.16-3A7BE0?style=flat-square&labelColor=24292F" /></a>
  <a href="packages/game-core/package.json"><img alt="Vitest 14/14" src="https://img.shields.io/badge/tests-14%2F14%20passing-3A7BE0?style=flat-square&labelColor=24292F&logo=vitest&logoColor=white" /></a>
  <a href="research/poker-lore.md"><img alt="Portrait de Paris" src="https://img.shields.io/badge/canon-Portrait%20de%20Paris-3A7BE0?style=flat-square&labelColor=24292F" /></a>
</p>
<p>
  <strong>简体中文</strong> ·
  <a href=".github/i18n/README.en.md">English</a>
</p>
<p>
  <a href="#核心架构">01 核心架构</a> &nbsp;&nbsp;
  <a href="#快速开始">02 快速开始</a> &nbsp;&nbsp;
  <a href="#玩法与角色">03 玩法与角色</a> &nbsp;&nbsp;
  <a href="#工程保障与验证">04 工程保障与验证</a> &nbsp;&nbsp;
  <a href="#仓库结构">05 仓库结构</a>
</p>
</div>

**Skill-Poker-Cards（技能斗地主）** 是一款将**法国巴黎标准扑克历史人物（*Portrait de Paris*）**、**出牌后响应打断机制**与**立体剪纸美术工艺**结合的独立多端卡牌游戏。工程采用全栈 TypeScript Monorepo 分层，以**多人联机权威架构**为核心，同时支持零服务端的单机人机模式开箱即玩。

> **设计边界与文化约定**：视觉与人物命名严格锚定法国巴黎标准牌型（12 宫廷人物 + 2 大小王，远离伪史附会）；核心玩法坚持“零数值养成、公平解锁、保留双刃剑技能博弈”；当前阶段聚焦 **模式一（技能斗地主 Demo）**，模式二（狂想规则）与模式三（跨界融合）留待后续演进。详见 [TECH_STACK.md](TECH_STACK.md)。

<img alt="01" src=".github/assets/route-01.svg" width="100%" />

## 核心架构

| 层级 | 包 / 目录 | 核心职责 |
| :--- | :--- | :--- |
| **共享规则内核** | `packages/game-core` | 纯 TypeScript 54 张牌引擎（14 种斗地主牌型、7 钩子技能框架、`pending_resolve` 响应打断状态机、`Zod` 指令校验、视角脱敏投影与非作弊启发式 AI，零平台/DOM 依赖） |
| **权威联机后端** | `packages/server` | `Node.js` + `Colyseus` 权威房间服务：6 位房号开房/加入、AI 补位、隐藏手牌隔离、响应窗口三层防拖延计时与断线重连保守托管 |
| **立体剪纸前端** | `packages/client` | `Vite` + TypeScript 表现层，无损集成 `design/` 立体剪纸牌桌、14 位巴黎角色立牌、14 张宫廷牌面与 Web Audio 拟音，通过统一会话适配器双模切换单机与联机 |
| **美术原型与考据** | `design/` · `characters/` · `research/` | 14 位 `400×600` 全身剪纸角色 SVG（含 `#bust` 牌桌半身视窗）、宫廷牌插画、角色技能档案及竞品/巴黎扑克史考据库 |

<img alt="02" src=".github/assets/route-02.svg" width="100%" />

## 快速开始

### 环境要求

| 工具 | 最低版本 | 说明 |
| :--- | :--- | :--- |
| **Node.js** | `>= 20` | 运行服务端、构建与测试 |
| **pnpm** | `>= 10` | 管理 Monorepo Workspace（仓库锁定 `pnpm@11.18.0`） |

### 安装与运行

```bash
# 1. 安装依赖
pnpm install

# 2. 启动前端（首页默认选择单机人机，无需后端即可完整游玩）
pnpm dev:client

# 3. 如需体验多人联机房间，另开终端启动 Colyseus 权威服务端（默认端口 2567）
pnpm dev:server
```

### 常用工作区命令

```bash
pnpm typecheck   # 全仓库严格 TypeScript 类型检查
pnpm build       # 构建 game-core / server / client
pnpm test        # 运行核心引擎单测、50 局 AI 守恒压测与服务端联机集成测试
```

<img alt="03" src=".github/assets/route-03.svg" width="100%" />

## 玩法与角色

### 标准模式

在首页选择 **5、10 或 20 轮**，点击「开始游戏」。每轮从三位随机角色中选一位出战。点击「标准模式」可以切换单机人机和多人联机。好友房按房主选择的轮数开局，快速匹配只匹配相同轮数。

本机账号初始有 **1,000 筹码**，按设备当地日期每天可签到领取 **1,000 筹码**。每轮结算后立即更新余额，零筹码或负筹码均可继续游戏。打满所选轮数后，可在「对局记录」展开查看每轮的角色、阵营、胜负及筹码变化。中途离开保留已结算的筹码，不生成整场记录。

账号和战绩保存在当前浏览器、当前站点的 IndexedDB 中。更换浏览器、站点地址或清除站点数据后，原存档不可用。联机时，同桌玩家可以看到筹码余额。账号 ID 和历史战绩只保存在本机。

### 模式规划

| 模式 | 状态 | 定位 |
| :--- | :---: | :--- |
| **标准模式 · 技能斗地主** | **已开放** | 传统三人 54 张斗地主 + 角色主动/被动技能 + 出牌后 `pending_resolve` 响应打断窗口，支持单机人机与 Colyseus 联机房 |
| **模式二 · 狂想模式** | 规划中 | 更大胆的规则变体（如五张同点炸、四王炸等），当前保持规则核心可扩展、暂不锁定具体实现 |
| **模式三 · 跨界融合** | 远期规划 | 将技能斗地主与肉鸽构筑、棋类/麻将/桌游等机制结合 |

### Demo 首发可玩双角色

| 牌面 | 角色 | 技能类型 | 核心机制（保留双刃剑博弈） | 设定档案 |
| :-: | :--- | :---: | :--- | :--- |
| **♥J** | **拉海尔（La Hire）** | 被动 / 觉醒 | 【狂热冲锋】农民阵营累计出牌 `13` 张 / 地主累计出牌 `10` 张觉醒；觉醒后每次出牌，紧邻下家（不论敌友）需连续打出两手压制牌，炸弹/王炸可一手破除 | [la-hire.md](characters/la-hire.md) |
| **♦K** | **凯撒（Julius Caesar）** | 主动 / 打断 | 【分而治之】每局 `2` 次发动机会、共 `4` 张削牌额度；在出牌后响应窗口内手动削去桌牌并实时预览新牌型（剩余牌须仍为合法斗地主牌型） | [caesar.md](characters/caesar.md) |

> 其余 12 位巴黎正典人物（♠K 大卫、♥K 查理、♣K 亚历山大、♠Q 帕拉斯、♥Q 朱迪斯、♦Q 拉结、♣Q 阿金尼、♠J 奥吉尔、♦J 赫克托、♣J 兰斯洛特及红/黑双王）均已完成全身立体剪纸立牌绘制，在选角页「全部角色 14」图鉴与牌桌 AI 席位中动态登场。

<img alt="04" src=".github/assets/route-04.svg" width="100%" />

## 工程保障与验证

- **反作弊视角隔离**：`projectStateForSeat()` 在服务端与 AI 边界强制剥离其他席位手牌 ID 与响应开关预设（`AUTO / ON / OFF`），杜绝客户端透视与 AI 读心。
- **54 张牌守恒与零死锁压测**：`packages/game-core` 内置 12 项 Vitest 单元测试，涵盖全部 14 种牌型边界、双角色技能规则以及 **50 局随机 AI-vs-AI 全流程压测**（每步校验 54 张牌守恒且 AI 单次决策 `< 100ms`）。
- **联机集成验证**：`packages/server` 集成测试覆盖 `/health` 健康检查、6 位房号加入、`Zod` 非法载荷拦截、隐藏手牌隔离、AI 补位完整对局与意外断线重连恢复。
- **响应窗口防拖延设计**：遵循三条件静默门控、超时 `100%` 默认放过、同回合递减计时（`6s → 4s → 3s`）及三层时间预算，兼顾打断爽感与对局节奏。

<img alt="05" src=".github/assets/route-05.svg" width="100%" />

## 仓库结构

```text
Skill-Poker-Cards/
├── .github/
│   ├── assets/               # Hero 深浅双语矢量卡、轨道分割线与 hero-config.json
│   └── i18n/                 # 英文镜像文档 README.en.md
├── packages/
│   ├── game-core/            # 纯 TS 规则引擎、技能系统、状态机、AI 与 Vitest 单测
│   ├── server/               # Colyseus 权威联机服务端与集成测试
│   └── client/               # Vite + TS 立体剪纸前端（单机 / 联机双适配器）
├── design/                   # 立体剪纸视觉原型、14 位巴黎角色 SVG 与宫廷牌面插画
├── characters/               # 首发角色核心设定档案（la-hire.md / caesar.md）
├── research/                 # 竞品玩法调研与法国巴黎扑克历史考据（含 raw/ 原始资料）
├── TECH_STACK.md             # 技术栈与多端演进约定
└── package.json              # pnpm Workspace 根配置与统一脚本
```

<details>
<summary><strong>参考资料与全员 14 角色清单</strong></summary>

- **技术与规则文档**：[TECH_STACK.md](TECH_STACK.md) · [竞品与交互调研](research/gameplay-competitors.md) · [巴黎扑克历史考据](research/poker-lore.md)
- **全员 14 位巴黎标准角色**：
  - 四王：`♠K 大卫` · `♥K 查理` · `♦K 凯撒`（侧脸朝右）· `♣K 亚历山大`
  - 四后：`♠Q 帕拉斯`（侧脸朝左）· `♥Q 朱迪斯` · `♦Q 拉结` · `♣Q 阿金尼`（持折扇不持花）
  - 四侍从：`♠J 奥吉尔` · `♥J 拉海尔` · `♦J 赫克托`（侧脸朝右）· `♣J 兰斯洛特`
  - 双王：`大王 红王` · `小王 黑王`

</details>
