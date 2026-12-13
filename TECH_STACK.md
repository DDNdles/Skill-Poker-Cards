# 技术栈约定

本项目采用 **全栈 TypeScript + 逻辑与表现彻底解耦** 的架构，兼顾 Demo 阶段极速验证与远期多端发布。

## 仓库分层（Monorepo）

```text
Skill-Poker-Cards/
├── packages/
│   ├── game-core/   # 纯 TypeScript 规则、技能、状态机与人机 AI（零引擎/平台依赖，单机与联机共用）
│   ├── client/      # 纯表现层前端（Demo 期本地直连 game-core 跑人机单机）
│   └── server/      # 权威联机服务端（下一阶段接入，复用 game-core）
├── characters/      # 角色设定档案
└── docs/            # 策划与规则文档（按需扩展）
```

## 已确定选型

- **语言与工程**：`TypeScript` + `pnpm` Workspace
- **规则测试**：`Vitest`（用于对 `game-core` 进行牌型、技能与 AI 边界自动化测试）
- **核心玩法形态**：以**多人联机对战**为主架构（`Node.js` + `Colyseus` + `Zod`，复用同一套 `game-core`，负责好友开房、状态同步、断线重连、按玩家视角过滤隐藏手牌及指令校验）
- **Demo 过渡形态**：因前期暂无服务器，Demo 第一版先在**纯 Web 端跑本地人机单机**（直连同一套 `game-core` 状态机与内置 AI），待核心手感验证后无缝接入 `server` 上联机

## 暂不锁定 / 延后决策

- **前端渲染方案（暂不规定）**：`packages/client` 仅作为表现层，通过统一状态与消息协议对接 `server` 与 `game-core`，具体渲染引擎（如 PixiJS、React 混合方案或 Cocos 等）留待后续按实际原型需求再定。
- **多端打包壳（Demo 期延后接入）**：待 Web Demo 验证完成后，按需对接各端发布方案：
  - Steam / PC 桌面端：Electron 或 Tauri
  - 移动端原生 App：Capacitor
  - 微信 / 抖音小游戏：Canvas 适配层或基于现有 `game-core` 接入 Cocos 表现层薄壳
