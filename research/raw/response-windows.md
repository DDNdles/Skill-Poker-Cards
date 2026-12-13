# 响应窗口（Response Window）与防拖延打断设计调研

> 项目：Skill Poker Cards（技能斗地主）
> 调研日期：2026-12-13
> 调研方法：magpie MCP（web_search / web_fetch）为主，共 24 次检索 + 5 次原文抓取；中英文双语。
> 说明：规则类结论优先引用官方规则集 / 官方规则书 / 官方公告 / 官方帮助中心；电子客户端的具体秒数若只有社区来源，会标注「社区/二手」。
> 本文所有 URL 均来自实际检索结果，未编造。

---

## 0. 一页结论（TL;DR）

1. **响应窗口本身不是问题，"每次都问"才是问题。** 主流电子卡牌的共同解法是：默认自动让过（auto-pass），只在"有合法动作"时停；再提供"预设监听 / 本回合不再问 / 完全控制"三档。
2. **对手回合的被动响应，最好做成"自动触发、无弹窗"**（炉石奥秘），或"固定顺序揭示、无响应"（漫威 Snap、宝可梦）。这两条路都能彻底消灭弹窗疲劳。
3. **主动打断型响应必须有代价、有预告、有上限。** 三国杀【无懈可击】之所以可接受，是因为它消耗一张手牌且可被反无懈；MTG 的 hold priority 必须口头声明，否则默认让过。
4. **超时的默认动作必须是"不响应 / 跳过"，绝不能自动消耗稀有资源。** 唯一例外是玩家事先写好的"常驻指令"（如"能削炸弹就自动削"）。
5. **防拖延靠三层：短窗口 + 递减计时 + 总预算/棋钟。** 单机 Demo 不需要硬性惩罚，但要把这套时间模型先做进状态机，联机才有地方接。
6. **被打断方的"被偷袭感"来自信息不对称和不可预期。** 解法是：剩余次数公开、触发条件公开、结果可预览、打断有明确插入动画、打断者付出可见成本。
7. **单机 AI 的响应要"演"出来：** 思考延迟 0.6–1.5 秒、有性格阈值、会明确"放过"、绝不在玩家出牌动画中抢拍。

---

## 1. 各产品机制对照表

| 产品 | 响应时机 | 是否强制询问 | 超时处理 | 防拖延手段 |
|---|---|---|---|---|
| **三国杀（桌游）** | 牌/锦囊"生效前"、濒死求桃、激将、流离等；一张牌的使用结算分"使用前 6 时机 + 使用中 5 时机" | 否（靠玩家自觉声明；电子版逐时机弹提示） | 桌游无系统超时；电子版超时视为放弃响应，出牌阶段时间到直接进弃牌阶段 | 电子版读条（"烧条"）、国战"预亮"、OL"无牌智能跳过"开关、逃跑/离线/久不响应转 AI 托管 |
| **炉石传说** | 奥秘只在**对手回合**满足条件时自动触发；无主动响应窗口 | 否（零弹窗） | 回合硬上限 75 秒；剩约 20 秒出现烧绳；上回合完全空过则下回合约 7 秒 | 烧绳视觉压力；无额外惩罚；动画可能吃掉回合时间（社区长期抱怨） |
| **游戏王** | 每个时点 / 连锁（咒文速度 1/2/3）；召唤成功、攻击宣言、效果处理完等 | 电子版默认逐时点询问，但可设 Auto / On / Off / Switch | 超时视为放弃该时点；MD 里超时会自动过 | "发动确认"三档 + "自我连锁"开关；玩家可切 OFF 避免"几百万次提示" |
| **万智牌 MTG** | 每个 step/phase 的 priority；stack 上可响应；hold priority 可连续施放 | 桌游默认口头让过；Arena 默认自动让过，只在有可行动作时停；MTGO 由 stops / auto-yield 决定 | MTGO：25–30 分钟棋钟，归零判负；Arena：30 秒 rope + 每 3 回合攒 1 次 30 秒 time out，连续两次自动让过判负 | 棋钟、rope、timeout 池、stops、F6 本回合全让、F3 清除全部自动让过、"无可用动作则全部让过" |
| **宝可梦 TCG** | **对手回合完全不能响应**；只有"被击倒后换出战宝可梦"；回合间 Pokémon Checkup 按固定顺序结算 | 否 | PTCG Live 每人约 20–25 分钟总计时；实体赛有慢打判罚 | 无每步弹窗；实体赛裁判对"故意拖满每一秒"可按 stalling 判罚 |
| **漫威 Snap** | 双方同时下牌，按 priority 顺序揭示；无响应窗口 | 否 | 未查到官方单回合秒数（见存疑） | 无弹窗；priority 公开（名字发光）且判定规则确定 |
| **符文之地传说 LoR** | 每次行动后优先权交替，对手可响应；法术分 Slow / Fast / Burst | 是（Pass 按钮），但"无可用选项"会自动过 | 默认 35 秒/回合；未用时间可存，上限 30 秒；烧绳后下回合 30 秒、再下回合 15 秒 | 时间银行 + 烧绳递减惩罚；auto-pass 可关（防信息泄露） |
| **斗地主（JJ / 欢乐系）** | 叫分、出牌 | 否 | 叫分 20 秒不叫 → 视为不叫并托管；出牌 15 秒 → 首引自动出最小单张 / 跟牌视为不跟，并托管 | 自动托管；掉线超时托管；无响应窗口概念 |

---

## 2. 分产品笔记

### 2.1 三国杀

#### 2.1.1 响应顺序与"公开 vs 私有"响应

官方规则集对"使用事件"的定义：

> "一个事件对另一个事件加以影响的形式"即响应；"时机是一个瞬间……凡是插入发生的事件都会导致正在进行的结算暂停，先进行插入的事件的结算。"
> —— [三国杀官方规则集 3.0 · 事件、响应与结算](https://gltjk.com/sanguosha/rules/glossary/event.html)

身份局的响应顺序（关键）：

> "从当前进行回合的角色开始，按逆时针的顺序轮流决定是否进行响应。"
> "【杀】必须由当前结算的目标角色本人响应。""锦囊牌可以由任何人响应。"
> —— [三国杀维基 · 使用](https://sgs.fandom.com/zh/wiki/%E4%BD%BF%E7%94%A8)

这条对 Skill Poker 非常重要：**响应可以是"私有的"（只有目标能响）或"公开的"（任何人都能响）**。私有响应弹窗少、责任清晰；公开响应博弈强、但容易变成全员等待。

#### 2.1.2 结算时机的细粒度（可直接借用的状态机）

一张牌的使用结算被拆成：

- 使用结算前 6 个时机：选择目标时 → 使用时 → 指定目标时 → 成为目标时 → 指定目标后 → 成为目标后
- 使用结算中 5 个时机：使用结算开始时 → **生效前** → 生效时 → 生效后 → 使用结算结束时

其中"生效前：可以对此牌进行响应"，响应结果可以令此牌被抵消，并跳过"生效时/生效后"。
—— [三国杀官方规则集 3.0 · 使用事件的结算流程](https://gltjk.com/sanguosha/rules/flow/use.html)

**启示**：响应窗口应绑定在"生效前"这一个明确节点，而不是模糊的"出牌后"。状态机里要有 `pending_resolve` 暂停点，响应插入后能回退/跳过后续结算。

#### 2.1.3 无懈可击：一个"可反制"的打断模板

- 使用时机：目标锦囊对目标角色生效前；抵消该锦囊对**一名**目标角色的效果。
- 【无懈可击】本身也是锦囊，所以可以被另一张【无懈可击】抵消，形成"无懈无懈"的链。
- 例：A 对 B 使用【顺手牵羊】，C 无懈，D 再无懈 C 的无懈，则 A 的锦囊恢复生效。
—— [三国杀维基 · 使用](https://sgs.fandom.com/zh/wiki/%E4%BD%BF%E7%94%A8)；无懈可击可被反无懈的连锁示例见搜索结果摘要与 [新浪博客 · 标准版锦囊牌解释](https://blog.sina.com.cn/s/blog_a61bf49501013r0q.html)

**可复用点**：
1. 打断要消耗一张具体资源（手牌），不是免费按钮。
2. 打断可以被反制，但链深度天然受手牌数量限制——不需要额外规则防刷。
3. 只抵消"对一名角色"的效果，避免一次响应把整张群体牌废掉——**打断的作用域要小**。

#### 2.1.4 电子版的读条、托管与超时

- 三国杀 OL 的响应时间条被玩家称为"烧条"：术语页明确写"因游戏响应时间进度条看起来像一条绳子，在拖时间时，红色的光点会慢慢把'绳子''烧'短，故称'烧绳子'"。
  —— [三国杀：一将成名 · 术语](https://sanguosha.youxi.com/211282862/211282871/211282893.html)
- 百科对"烧条"的定义：回合制游戏中故意把单回合操作时间耗到最后一刻的消极行为；起源自炉石"烧绳子"，后被阴阳师、三国杀玩家沿用。
  —— [百度百科 · 烧条](https://baike.baidu.com/item/%E7%83%A7%E6%9D%A1/56103531)
- 三国杀 OL 2022-06-14 公告明确加入两项防拖延功能：
  > "新增无牌智能跳过功能。该功能可在设置-牌局中进行开关调整。"
  > "AI 智能托管：……针对逃跑、离线、长时间不响应的情况，增加 AI 智能托管功能。"
  —— [三国杀 OL 官方公告](https://www.sanguosha.com/news/20220612_7356_3416)
- 规则书对出牌阶段时间结束的处理："在出牌阶段中，不想出、没发出或时间结束时，就进入弃牌阶段。"
  —— [萌娘百科 · 三国杀/游戏规则](https://mobile.moegirl.org.cn/%E4%B8%89%E5%9B%BD%E6%9D%80/%E6%B8%B8%E6%88%8F%E8%A7%84%E5%88%99)
- 国战"预亮"是"预设监听"的桌游原型：只有"特定时机才能发动"的技能可以预亮；官方 FAQ 同时说明"这些技能需要发动时，都会有时间提示你发动，即使没预亮也不会错过发动时机"。
  —— [三国杀 OL 国战 FAQ](http://g.iqiyi.com/sanguosha/news/321002.html)

**注意**：三国杀电子版具体读条秒数（如 15 秒/30 秒）未查到官方文档，见存疑。

#### 2.1.5 身份局多人响应的体验问题

8 人身份局里，一张【南蛮入侵】要按座次逐个问"出不出杀"，再加上无懈窗口，等待感非常强。三国杀社区的"烧条"争议、以及官方后来加"无牌智能跳过 / AI 托管"，本质上都是在补这个洞。**Skill Poker 不应复制"每个目标都弹一次"的模式**，而应把多人响应压缩成"一次公开窗口 + 按座次静默结算"。

---

### 2.2 炉石传说

#### 2.2.1 奥秘：对手回合的"零弹窗"被动响应

- 官方补丁说明（2014）："Secrets can now only activate on your opponent's turn."
  —— [Hearthstone Patch Notes 1.0.0.4944](https://eu.battle.net/hearthstone/en/blog/13154924/hearthstone-patch-notes-1004944-all-that-glitters-12-03-2014)
- Wiki：奥秘打出后只在对手回合、满足条件时触发；唯一例外是"在你的回合开始时触发"的少数奥秘（如 Competitive Spirit）。
  —— [Hearthstone Wiki · Secret](https://hearthstone.wiki.gg/wiki/Secret)
- 同一触发点上多个奥秘/触发效果，按"打出顺序"（先打出先触发）结算。
  —— 同上；[暴雪官方论坛讨论](https://us.forums.blizzard.com/en/hearthstone/t/in-which-order-do-secrets-trigger/14852)

**设计价值**：这是"对手回合响应"的最低摩擦形态——**不询问、不暂停、自动结算，只在触发时播放短动画并揭示**。适合做"被动技能/装备/领域"类效果，不适合"削牌"这种需要选择目标的主动打断。

#### 2.2.2 烧绳与回合时长

- 每回合上限 75 秒，到点自动结束；动画可能让回合超过 75 秒，服务器会用"slush"在下一回合补时间。
- 剩余约 20 秒时出现烧绳；绳子烧到"结束回合"按钮即回合结束。
- 若某玩家上回合完全没操作直到被强制结束，下回合开始就是更快的绳子，只有约 7 秒；一旦做出任何操作，绳子消失并恢复到 75 秒。
- 前两回合的计时器更短（Patch 10.2.0）。
  —— [Hearthstone Wiki · Turn](https://hearthstone.wiki.gg/wiki/Turn)；[炉石中文维基 · 回合](https://hearthstone.huijiwiki.com/wiki/%E5%9B%9E%E5%90%88)

**可复用点**：
1. 计时器对玩家**不可见**，只在最后 20 秒用视觉（绳子）提示——减少全程倒计时的焦虑。
2. "空过惩罚"：上回合完全不动作 → 下回合 7 秒。这是很温和的防挂机机制。
3. 动画不应吃掉决策时间；炉石没做好，社区长期抱怨（见下）。

#### 2.2.3 发现 / 抉择的弹窗节奏

- "发现"是模态三选一：选项出现前不能进行其他操作；选项出现后也必须先选完。若选项因 bug 不出现，回合会一直空转到超时，然后**随机替你选一张**。
  —— [暴雪论坛 Bug 报告](https://us.forums.blizzard.com/en/hearthstone/t/discover-cards-not-showing-choices/39747)
- 社区分析指出："发现选项出现得太慢却会早早卡住操作空间"是炉石操作流畅性的最大历史遗留问题之一。
  —— [旅法师营地 · 手速梗成真](https://www.iyingdi.com/tz/post/5228870)
- 动画无法关闭，且动画时间计入回合；这是炉石长期被批评的点。
  —— [Hearthstone Top Decks](https://www.hearthstonetopdecks.com/should-we-finally-be-allowed-to-turn-off-animations-in-hearthstone)；[暴雪论坛](https://us.forums.blizzard.com/en/hearthstone/t/animation-delay-needs-to-pause-timer/135796)

**可复用点**：
- 模态选择（发现/三选一）应尽量**不阻塞**其他操作，或明确暂停计时。
- 超时默认"随机"只适合无资源成本的发现；**有成本的技能绝不能随机/自动使用**。

#### 2.2.4 断线重连

官方补丁说明：断线后有 **60 秒**重连时间，游戏继续进行，不会原地暂停。
—— [Hearthstone Patch Notes 1.0.0.4944](https://eu.battle.net/hearthstone/en/blog/13154924/hearthstone-patch-notes-1004944-all-that-glitters-12-03-2014)

---

### 2.3 游戏王

#### 2.3.1 连锁与优先权

- 咒文速度：1 速（通常魔法、怪兽诱发效果等）、2 速（速攻魔法、通常/永续陷阱、诱发即时效果）、3 速（反击陷阱）。2 速可连锁 1/2 速，3 速可连锁全部。
- 一方发动效果后优先权转移给对手；双方都放弃后，连锁**后进先出**结算。
  —— [游戏王 DL Wiki · 卡片的效果](https://wiki.biligame.com/ygodl/%E5%8D%A1%E7%89%87%E7%9A%84%E6%95%88%E6%9E%9C)；[OCG Rule · 优先权](https://ocg-rule.readthedocs.io/zh_CN/2017.4/c03/%E4%BC%98%E5%85%88%E6%9D%83.html)
- 同一时点多个诱发效果组成连锁的顺序（SEGOC）：回合玩家必发 → 对手必发 → 回合玩家选发 → 对手选发。
  —— [TurnZero HQ · Yu-Gi-Oh Chains](https://turnzerohq.com/yugioh/yugioh-chains)

#### 2.3.2 "错过时点"：响应窗口设计的反面教材

- "……时，……才能发动"的选发诱发效果，必须紧跟满足条件的瞬间发动；若中间插入了其他效果的处理，就"错过时点"（タイミングを逃す），之后不能再发。
  —— [游戏王公式用语（8）](https://www.bilibili.com/read/cv585206)
- 这是实体规则中最常引发争议的部分之一；电子版必须精确到每个时点询问，否则玩家会"漏发"。
  —— [Yugipedia · Talk:Missing the timing](https://yugipedia.com/wiki/Talk:Missing_the_timing)

**对 Skill Poker 的启示**：**不要让响应窗口"过期作废"得过于隐蔽**。如果削牌只能在"牌刚落到桌上"的 1 秒内响应，必须有非常明确的视觉提示和"窗口已关闭"的反馈；否则玩家会觉得被规则坑了。更稳妥的做法是给一个显式的 5–6 秒窗口，而不是"过了这个村没这个店"。

#### 2.3.3 Master Duel 的提示频率控制（最值得抄）

- **自我连锁（Self Chain）**：On = 双方连锁都询问；Auto = 只询问对方连锁；Off = 不询问。
- **发动确认（Activation Confirmation）**：Off / Auto / On，另有 Hold 1/2/3、Switch 等模式，可在对局中右下角切换。
- 社区共识：默认 Auto 在抽牌阶段/准备阶段不会提示，想在这些时点开陷阱必须切 On；但一直 On 会"被几百万次提示拖到超时"。
  —— [9game · MD 设置翻译](https://www.9game.cn/wdsjd/8754707.html)；[Out of Games · MD prompts](https://outof.games/realms/yugioh/guides/225-activation-confirmation-toggle-function-how-to-make-the-most-of-master-duels-prompts)；[GameFAQs 讨论](https://gamefaqs.gamespot.com/boards/326299-yu-gi-oh-master-duel/80220752)

**可复用点**：
1. 提示频率必须是**玩家可调的三档**，而不是产品单方面决定。
2. 默认档要"少打扰"（Auto），但必须保证"不会漏掉真正想响应的事"——用一次性的"本回合全提示"来兜底。
3. 对局中可随时切换，切换入口要显眼（MD 放在右下角）。

---

### 2.4 万智牌 MTG

#### 2.4.1 优先权（Comprehensive Rules 117）

- 117.1：有优先权的玩家才能施放咒语、启动异能、执行特殊动作。
- 117.3a：每个步骤/阶段开始时，主动玩家先获得优先权。
- 117.3c：玩家施放咒语/启动异能后，**该玩家再次获得优先权**（这就是 hold priority 的规则依据）。
- 117.3d：有优先权者选择不动作即"让过"，按回合顺序传给下一位。
- 117.4：所有人连续让过，栈顶咒语/异能结算；若栈为空，步骤/阶段结束。
- 117.7：在栈上响应而施放的咒语先结算。
  —— [MTG Wiki · Timing and priority（引用 CR）](https://mtg.wiki/page/Timing_and_priority)

#### 2.4.2 Hold priority 与"快捷方式问题"

- 实体对局中，玩家默认假设你"让过"，除非你明确说"我保持优先权"。如果不声明就连放两张，容易引发表面争执。
  —— [Culture of Gaming · MTG Priority Explained](https://cultureofgaming.com/mtg-priority-explained-passing-holding-and-table-shortcuts-that-cause-fights)
- **启示**：UI 上"保持优先权/继续响应"必须是一个显式开关，不能靠玩家猜。默认 = 让过。

#### 2.4.3 MTGO：stops 与 auto-yield（预设监听的教科书）

官方 Getting Started 页面：

- 阶段栏可设置 stop；**stop 必须在进入该阶段之前打开**。
- "Yield Until Next End Step"：无论是否设了 stop，都会让过优先权直到当前回合的结束步骤。
- 可对某个特定效应设置"让过直到回合结束"或"无限期让过"；也可自动决定某些可选异能的结算。
- 按 **5** 清除所有 auto-yield 和自动决定。
- 快捷键：1 = Pass Priority/OK；2 = 让过直到你能响应；6 = 让过到回合结束；8 = "No Possible Play: Yield All"（无可用动作时跳过所有 stop，但仍会确认攻击者/阻挡者）。
  —— [MTGO 官方 · Tips and Tricks](https://www.mtgo.com/getting-started/getting-started-tips-tricks)；[MTGO 快捷键视频](https://www.youtube.com/watch?v=BoH-QbhBWMk)

**可复用点**：
1. "预设监听"要能按**效应**（而不是按按钮）设置：例如"当对手打出炸弹时提醒我"，而不是"每个出牌都问我"。
2. 一定要有"一键清除所有预设"（F3/5），否则玩家会忘记自己设过什么。
3. "无可用动作则全部让过"是降低点击量的关键；但要保留强制确认点（攻击/阻挡），防止误操作。

#### 2.4.4 MTGA：默认自动让过 + stops + full control

- Arena 默认会在你"没有可响应动作"时自动让过，以保持流畅；这也意味着对手能从中读出"你没牌"。
- 想 bluff 或确保拿到优先权：点阶段图标设 stop，或按 Ctrl（临时 full control）/ Ctrl+Shift（永久 full control）。
- Enter = 让过回合（除非对手有动作）；Space = 让过优先权。
  —— [ASAP BG to MTGA · Playing a match](https://sites.google.com/view/asap-bg-to-mtga/playing-a-match)；[Draftsim · MTGA shortcuts](https://draftsim.com/mtg-arena-keyboard-shortcuts)；[Flipside Gaming](https://flipsidegaming.com/blogs/magic-blog/mtg-arena-hot-keys-and-using-the-interface)
- 代价：full control 会"每一步都停"，非常烦；只建议在关键回合用。
  —— [Draftsim](https://draftsim.com/mtg-arena-keyboard-shortcuts)

#### 2.4.5 MTGA / MTGO 的防拖延

- MTGO 用棋钟：每位玩家 25–30 分钟，只在自己有优先权时走表，归零判负。
  —— [Draftsim · Slow Play in Magic](https://draftsim.com/mtg-slow-play)；[Star City Games · Managing The Clock](https://articles.starcitygames.com/articles/managing-the-clock)
- Arena：单局有 30 秒 rope；每 3 个回合没有烧绳会攒 1 次 30 秒 timeout；连续两次因超时被自动让过会判负。Bo3 另有 30 分钟比赛钟。
  —— [MTGA Assistant · Match Playing Peculiarities](https://mtgaassistant.net/Article/MTG-Arena-Match-Playing-Peculiarities-Guide)（社区整理，非官方）
- 实体 MTG 对慢打有 Tournament Rules 5.5 与判罚；社区长期讨论"该不该上棋钟"。
  —— [Draftsim · Slow Play](https://draftsim.com/mtg-slow-play)

**可复用点**：
- **棋钟 > 单回合 rope**：棋钟把拖延的成本转嫁给拖延者自己，天然抑制"每回合烧满"；但对手也会被"你思考很久"折磨。
- **单回合 rope + 时间池**是折中：短窗口保证节奏，timeout 池给复杂局面留余地。

---

### 2.5 宝可梦 TCG / 漫威 Snap / LoR / 斗地主

#### 2.5.1 宝可梦 TCG：官方明确"对手回合什么都不做"

官方规则书原文：

> "During your opponent's turn, you do not do anything except replace your Active Pokémon if it gets Knocked Out."
> —— [Pokémon TCG Rules（官方 PDF）](https://www.pokemon.com/static-assets/content-assets/cms2/pdf/trading-card-game/rulebook/par_rulebook_en.pdf)

回合间只有 Pokémon Checkup：按 Poisoned → Burned → Asleep → Paralyzed 的固定顺序处理，然后检查击倒。
—— 同上

**结论**：宝可梦是"零响应窗口"的极端案例。它用"回合间固定结算"替代了"对手回合打断"，因此完全不存在弹窗疲劳。代价是策略深度靠构筑和先后手，而不是交互。

PTCG Live 计时：社区资料称每人约 20–25 分钟总计时，超时判负；不同来源数字略有差异。
—— [SUPERJUMP 新手 guide](https://www.superjumpmagazine.com/a-complete-beginners-guide-to-playing-pokemon-tcg-live)；[Pokémon Zone](https://www.pokemon-zone.com/articles/tcg-pocket-timer)

实体赛防拖延：官方 Tournament Handbook 给出慢打参考（如"宣告攻击 15 秒、考虑出牌 10 秒、对手宣布结束回合后 5 秒内开始"），并明确"故意把每个动作拖满时间"可按 stalling 判罚。
—— [Play! Pokémon TCG Tournament Handbook（官方 PDF）](https://www.pokemon.com/static-assets/content-assets/cms2/pdf/play-pokemon/rules/play-pokemon-tcg-tournament-handbook-en.pdf)

#### 2.5.2 漫威 Snap：同时提交 + 固定优先级揭示

官方帮助中心：

> "The player who is currently winning will reveal their cards first. If it is currently a tie, the reveal order is random."
> —— [MARVEL SNAP Help Center](https://marvelsnap.helpshift.com/hc/en/3-marvel-snap/faq/38-whose-cards-are-revealed-first-during-a-turn)

优先级判定：赢下更多区域者优先；平局看总战力；再平则随机。名字发光表示你先揭示。
—— [Untapped.gg · How Priority Works](https://blog.snap.untapped.gg/marvel-snap-wiki-how-priority-works)

**设计价值**：双方同时决策、按公开规则顺序结算，**没有任何"等待对手响应"的窗口**。这适合快节奏、低操作量的游戏；不适合需要"看对手出牌再决定"的打断型技能。

#### 2.5.3 LoR：优先权交替 + 时间银行 + 烧绳递减

- 每次行动后优先权交给对手；对手可出 Fast/Burst 法术响应；双方都 Pass 才结算。
  —— [Rock Paper Shotgun · LoR rounds](https://www.rockpapershotgun.com/how-legends-of-runeterras-rounds-work)；[Mastering Runeterra · Priority](https://masteringruneterra.com/mastering-lor-priority)
- 法术速度：Burst 不可响应；Fast 可响应；Slow 只能在自己回合、栈空时用。
  —— [LoL Wiki · Spell (LoR)](https://leagueoflegends.fandom.com/wiki/Spell_(Legends_of_Runeterra))
- 回合计时：默认 35 秒；计时条只在最后 30 秒出现；未用完的时间可存入"时间银行"，上限 30 秒；烧绳后下回合 30 秒、再下回合 15 秒；只要在计时结束前行动/Pass 就清除惩罚。
  —— [LoL Wiki · LoR Round Timer](https://wiki.leagueoflegends.com/en-us/LoR:Round_Timer)
- 无可用选项时自动 Pass；该功能可关闭（因为自动 Pass 会泄露"我没牌"的信息）。
  —— [IGN · LoR Review](https://za.ign.com/legends-of-runeterra/143578/preview/legends-of-runeterra-review-in-progress)

**这是最适合 Skill Poker 参考的时间模型**：短回合 + 可存时间 + 烧绳递减 + auto-pass 可关。

#### 2.5.4 斗地主（同品类直接先例）

JJ 斗地主规则（百度百科）：

> 叫分："20 秒不叫分则视为不叫分且托管。"
> 出牌："15 秒不出牌时有首引权则自动出最小的一张牌且托管，跟牌时视为不跟牌且托管。"
> 托管和断线："点击'托管'按钮，规定时间未出牌以及断线者将由系统自动托管。"
> —— [百度百科 · JJ 斗地主](https://baike.baidu.com/item/JJ%E6%96%97%E5%9C%B0%E4%B8%BB/5276376)

另一斗地主实现：叫分超时自动不叫；出牌超时自动过牌或打最小单张；掉线超过 30 秒视为自动离开。
—— [OtomeLife · 斗地主规则](https://otomelife.cn/t/doudizhu)

**关键借鉴**：
- 斗地主玩家已经习惯 **15 秒出牌 + 超时自动最小牌/不跟 + 托管**。Skill Poker 的响应窗口不应比 15 秒更长。
- "超时自动出最小牌"是**损失最小化**的默认动作；对应到响应窗口，默认应是"不响应"，而不是"自动用技能"。

---

## 3. 可直接抄的交互规范清单

> 以下 14 条按"何时弹 → 弹多久 → 默认选什么 → 怎么防误触/防拖"组织，括号内为参考来源。

### A. 何时弹

1. **只在"三条件同时满足"时弹**：① 该玩家有剩余技能次数；② 当前牌型/牌张命中技能条件；③ 该玩家未设置"本回合跳过"或"永久自动跳过"。否则完全静默。
   （参考：MTG Arena 只在有可行动作时停；三国杀 OL"无牌智能跳过"）
2. **默认 auto-pass，而不是默认询问**。把"每次都问"改成"只在可能改变结果时问"。
   （参考：MTGO auto-yield、LoR auto-pass、YGO 发动确认 Auto）
3. **提供三档监听**：`本次跳过` / `本回合不再问` / `常驻规则（例如：只在能削炸弹时问我）`。默认选中"本次跳过"，不默认永久关闭。
   （参考：MTGO yield until end of turn / indefinite yield；三国杀国战"预亮"）
4. **对手回合的被动效果不要弹窗**，改成自动触发 + 短动画 + 日志。
   （参考：炉石奥秘）
5. **多人局只开一次公开窗口**，按座次静默结算；不要每个目标各弹一次。
   （参考：三国杀身份局逐座次询问造成的等待问题）

### B. 弹多久

6. **首次教学窗口 10 秒（可暂停）**；正式对局 **6 秒**；联机排位 **5 秒**；同一回合内第 2/3 次窗口递减为 **4 秒 / 3 秒**。
   （参考：斗地主 15 秒出牌、LoR 35 秒回合 + 烧绳递减、炉石 20 秒烧绳提示）
7. **倒计时最后 2 秒才加强提示**（脉冲 + 音效），平时只显示细环，不显示巨大数字，降低焦虑。
   （参考：炉石只在最后 20 秒出绳子；LoR 只在最后 30 秒显示计时条）
8. **动画不占用响应计时**：计时由服务器/本地逻辑时钟驱动，动画可跳过或加速。
   （参考：炉石动画吃掉回合时间的反面案例）

### C. 默认选什么

9. **超时默认 = 不响应 / 跳过**，绝不自动消耗技能次数、绝不自动削牌。
   （参考：斗地主超时"不跟"；三国杀超时视为放弃响应）
10. **默认按钮是"放过"**，视觉权重高于"削牌"；"削牌"按钮放在右侧次级位置，避免手滑。
    （参考：通用防误触；BGA undo policy）
11. **只有"消耗最后一次技能 / 削炸弹 / 不可逆高价值"才二次确认**（长按 0.4 秒或"确认削牌"），普通削牌不二次确认，避免确认疲劳。
    （参考：Undo vs Confirmation UX；BGA undo policy）
12. **超时后给一条非阻塞提示**："已自动放过 · 可撤销 3 秒"——如果规则允许在结算前撤销；若不允许，则只显示结果，不提供假撤销。
    （参考：Undo toast 模式）

### D. 防拖延 / 防误触 / 断线

13. **三层时间预算**：
    - 单窗口硬上限（6 秒）；
    - 每回合响应总预算（例如 20 秒，用完自动跳过后续窗口）；
    - 每局响应总预算（例如 60 秒，仅联机）。
    （参考：MTGO 棋钟、MTGA timeout 池、LoR 时间银行）
14. **断线/久不响应 → AI 托管，托管策略保守**：不用稀有技能、不用炸弹、不主动削牌；玩家回来后在日志里显示"托管期间跳过 N 次响应"。
    （参考：三国杀 OL"AI 智能托管"、斗地主自动托管、炉石 60 秒重连）

### E. 显示与复盘

15. **响应来源必须可追溯**：弹窗标题写"♥J 拉海尔 · 强制连出两手"，结算后日志写"凯撒削去 3 张，剩余 1 次"。
16. **被打断方看到"结果预览"**：削牌前用 1.5 秒高亮待削牌张 + 显示削后牌型（"需要接：单张 K"），再落结算。
17. **设置项**：响应窗口开关（仅单机）、动画速度 1x/1.5x/2x/瞬时、自动跳过条件、音效/震动。
    （参考：炉石无法关动画的教训；通用无障碍 reduced motion）

---

## 4. 针对"削牌打断"技能的专门建议

### 4.1 如何让被打断方不觉得被偷袭

**问题根源**：削牌发生在"我已经出完牌、正准备看下家接牌"的时刻；如果此时桌面突然变化、且我不知道对手还有几次、能削什么，就会产生"被阴了"的感觉。

**建议组合拳**：

1. **剩余次数公开**：凯撒头像旁常驻显示"削牌 2/4"。次数是公开信息，不需要猜。
   （参考：炉石奥秘只公开"有奥秘"不公开内容；这里反其道——次数公开、选择隐藏，降低不确定性焦虑）
2. **触发条件公开**：技能描述用一句话写清"任意玩家出牌后，可削去桌上 1–3 张同点牌"。不要让玩家从实战中"悟"规则。
3. **响应前有"预备"信号**：凯撒技能就绪时，头像出现刀光/台词；对手出牌后，若 AI/玩家选择响应，先播放 0.3 秒"按住刀"的预备动作，再进入削牌选择。**先预告，后动手**。
4. **插入动画明确"因果"**：桌面中央出现一道剪切线 → 被削的牌飞入弃牌堆 → 剩余牌重新排列 → 显示"现在需要接：XX"。整个过程 ≤1.2 秒，可点击加速。
   （参考：三国杀"生效前"插入结算的清晰时序；炉石奥秘触发动画）
5. **打断者付出可见成本**：每次削牌消耗 1 次技能 + 弃 1 张手牌（或失去 1 点体力）。让被打断方看到"他也疼"，而不是"免费打我"。
   （参考：三国杀无懈可击消耗一张手牌）
6. **给被打断方一次"止损"机会（可选，限 1 层）**：被打断方可以弃 1 张牌保护其中 1 张不被削，或让削牌数量 -1。**只允许一层反制**，避免"无懈无懈"式的链式等待。
   （参考：三国杀无懈可击可反制，但受手牌数量天然限制；这里用规则硬限制层数）
7. **结果确定、不随机**：削哪几张必须由打断者明确选择，且有预览；不能"随机削"。随机性会放大"被偷袭"感。
8. **赛后复盘**：结算页显示"本局你被削 3 次，损失 2 个炸弹"，并标注每次的剩余次数。透明化能显著降低"黑箱"感。

### 4.2 如何限制恶意拖延

1. **窗口只在"能削"时开**：没次数、没命中条件、托管中 → 不弹。仅这一条就能砍掉 80% 的等待。
2. **单窗口 5–6 秒 + 同回合递减**（6→4→3）。同一回合最多开 2 次削牌窗口（技能本身限制 4 次/局，但可加"每回合 1 次"上限）。
3. **"本回合不再问"一键静音**：玩家点一次，本回合后续出牌不再弹；下回合恢复。避免"我这一手不想削，但每个出牌都问我"。
4. **响应预算**：每人每局 30–60 秒响应总时长（仅联机），用完自动跳过；单机不启用，避免打断心流。
5. **超时 = 跳过，不自动削**。如果玩家设置了"能削炸弹就自动削"的常驻指令，才允许自动使用；且该指令必须在设置里二次确认开启。
6. **托管策略保守**：断线/离线转 AI 时，AI 不主动削牌、不用最后一次技能；回来后显示托管日志。
7. **信誉/行为记录（联机）**：记录"平均响应时长 / 超时率"；连续多局故意烧条 → 匹配隔离或信誉分扣减。Demo 阶段可只记录不惩罚，用于调参。
   （参考：MTGA/MTGO 的 rope/棋钟；三国杀 OL 的 AI 托管；实体赛 stalling 判罚）
8. **观战/对手视角不显示预设条件**：只显示"剩余次数"和"是否处于待命"，不显示"他设置了只在炸弹时提醒"。防止信息泄露导致的反向利用。

### 4.3 单机 AI 如何表现响应

1. **思考延迟 0.6–1.5 秒**，并配合头像微动作/台词（"凯撒眯起眼睛"）。不要 0 帧响应，也不要每次都拖满 6 秒。
2. **AI 有性格阈值**：
   - 激进型凯撒：只要能把炸弹削到 ≤2 张就响应；剩余次数 ≥2 时更愿意用。
   - 保守型凯撒：只在"削完能直接改变胜负"或"对手剩牌很少"时响应。
   - 用"手牌评估 + 剩余次数 + 当前牌型价值"算一个分数，超过阈值才响应。
3. **AI 要会"放过"，并且让玩家看见**：选择不响应时，播放一个 0.5 秒的"按住刀又松开"的动作 + 台词"还不是时候"。这教会玩家"窗口存在，但 AI 选择不用"，比静默跳过更有张力。
4. **AI 不抢拍**：必须等玩家出牌动画结束、牌落桌、牌型文字出现后，才进入响应窗口。避免"我还没看清自己出了什么，AI 就削了"。
5. **AI 响应前有预告**：技能就绪时头像常驻刀光；响应时先 0.3 秒预备动作，再高亮待削牌。让玩家有"啊，它要动手了"的心理准备。
6. **难度分级只改"阈值 + 延迟"，不改规则**：
   - 简单：延迟 1.5–2 秒，只在明显高价值时削，且不使用最后一次技能；
   - 普通：延迟 1–1.5 秒，按分数阈值；
   - 困难：延迟 0.6–1 秒，会用"削到剩 1 张"的精确操作，但**不读心**（只基于公开信息 + 已出牌记忆）。
7. **单机不启用硬倒计时**：保留窗口节奏供未来联机验证，但玩家可以慢慢想；设置里提供"AI 思考加速/跳过"。
   （参考：炉石冒险模式无时间限制；三国杀 OL 单机/PVE 的宽松计时）
8. **首局教学**：第一局 AI 必有一次"教学削牌"，配合慢镜头和解说；前 3 局 AI 不用最后一次技能，避免新手被劝退。

---

## 5. 浏览器补查清单

| 站点 | 关键词 | 期望内容 |
|---|---|---|
| `sanguosha.com` 官网公告/规则 | 三国杀 OL 读条 秒数、超时 自动、托管、无懈可击 提示 | 官方对响应窗口时长的说明；电子版超时默认动作的准确描述 |
| `gltjk.com/sanguosha/rules` | 使用结算流程、响应、时机、身份局座次 | 已抓到；可补"打出事件的结算流程""伤害事件的结算流程"以细化状态机 |
| `hearthstone.wiki.gg` / `huijiwiki.com` | Secret、Turn、Discover、animation、reconnect | 已抓到 Turn/Secret；可补"Discover"页面的具体交互与计时行为 |
| `yugioh-card.com` 官方规则书 | Official Rulebook v10、Chain、Priority、Missing the Timing | 官方 PDF 对连锁/优先权/错过时点的原文；用于替代二手来源 |
| `mtg.wiki` / `magic.wizards.com/en/rules` | Comprehensive Rules 117、hold priority、shortcuts | 已抓到 CR 117；可补 CR 117.3c/117.7 的官方页面链接 |
| `mtgo.com` | stops、auto-yield、chess clock、F6/F3 | 已抓到官方 Tips；可补 MTGO 用户手册的棋钟初始时长 |
| `mtgaassistant.net` / `draftsim.com` | rope、timeout、full control、30 minutes | 已抓到；属于社区整理，需用官方 FAQ 交叉验证 |
| `pokemon.com` 规则书/赛事手册 | opponent's turn、Pokémon Checkup、stalling、timer | 已抓到官方 PDF；可补 PTCG Live 官方 FAQ 的准确计时 |
| `marvelsnap.helpshift.com` | priority、reveal order、turn timer | 已抓到 priority；可补官方对回合计时的说明 |
| `wiki.leagueoflegends.com/en-us/LoR:Round_Timer` | 35 seconds、bank、roping penalty | 已抓到；可补官方 LoR 支持页面对 timer 的说明 |
| `baike.baidu.com` / `otomelife.cn` | 斗地主 15 秒、20 秒、托管、掉线 | 已抓到 JJ 规则；可补腾讯欢乐斗地主官方规则页 |
| `en.doc.boardgamearena.com/BGA_Undo_policy` | undo、misclick、confirmation | 已抓到；用于"撤销 vs 二次确认"的取舍 |
| `gamedeveloper.com` | turn timers、rope、anti-stall | 已抓到一篇设计文章；可补更多"计时器设计"案例 |

---

## 6. 存疑点

1. **三国杀电子版响应读条的具体秒数**：官方公告只提到"无牌智能跳过"和"AI 智能托管"，未给出统一秒数；不同模式/版本可能不同。本文只写"存在读条"，不写具体数字。
2. **三国杀超时的默认动作是否因模式而异**：出牌阶段时间到进弃牌阶段有规则书依据；但"响应窗口超时是否自动放弃""弃牌阶段超时如何自动选牌"未查到官方统一说明。
3. **炉石 60 秒重连**来自 2014 年补丁说明，当前版本可能已调整；只能作为"历史设计参考"。
4. **炉石"发现选项不出现则随机选一张"**是 Bug 报告中的现象，不是设计意图；不能当作官方规则引用。
5. **MTGA 的 30 秒 rope、每 3 回合攒 timeout、连续两次判负**来自社区整理（MTGA Assistant），非官方文档；数字可能随版本变化。
6. **MTGO 棋钟 25 分钟 vs 30 分钟**：不同年代/赛事不同（SCG 文章提到从 30 分钟改为 25 分钟）；本文并列写出。
7. **PTCG Live 计时 20 分钟 vs 25 分钟**：不同来源冲突；官方 FAQ 未在本次检索中抓到明确数字。
8. **漫威 Snap 单回合计时秒数**：未查到官方说明；本文不写具体数字。
9. **游戏王 Master Duel 的 Auto/On/Off 具体判定边界**：社区描述为"Auto 在抽牌/准备阶段不提示"，但官方未给出完整时点列表；不同版本可能调整。
10. **"响应窗口"在斗地主类游戏中的先例**：JJ/欢乐斗地主只有"出牌超时托管"，没有"对手出牌后响应"的概念；Skill Poker 属于品类创新，不能直接照搬其数值，需要自测。

---

## 7. 主要来源

### 三国杀
- [三国杀维基 · 使用](https://sgs.fandom.com/zh/wiki/%E4%BD%BF%E7%94%A8)
- [三国杀官方规则集 3.0 · 事件、响应与结算](https://gltjk.com/sanguosha/rules/glossary/event.html)
- [三国杀官方规则集 3.0 · 使用事件的结算流程](https://gltjk.com/sanguosha/rules/flow/use.html)
- [三国杀官方规则集 3.0 · 游戏的流程](https://gltjk.com/sanguosha/rules/flow/game.html)
- [三国杀 OL 2022-06-14 公告（无牌智能跳过 / AI 智能托管）](https://www.sanguosha.com/news/20220612_7356_3416)
- [三国杀：一将成名 · 术语（烧绳子/响应时间进度条）](https://sanguosha.youxi.com/211282862/211282871/211282893.html)
- [三国杀 OL 国战 FAQ（预亮）](http://g.iqiyi.com/sanguosha/news/321002.html)
- [百度百科 · 烧条](https://baike.baidu.com/item/%E7%83%A7%E6%9D%A1/56103531)
- [萌娘百科 · 三国杀/游戏规则](https://mobile.moegirl.org.cn/%E4%B8%89%E5%9B%BD%E6%9D%80/%E6%B8%B8%E6%88%8F%E8%A7%84%E5%88%99)

### 炉石传说
- [Hearthstone Wiki · Secret](https://hearthstone.wiki.gg/wiki/Secret)
- [Hearthstone Wiki · Turn](https://hearthstone.wiki.gg/wiki/Turn)
- [炉石中文维基 · 回合](https://hearthstone.huijiwiki.com/wiki/%E5%9B%9E%E5%90%88)
- [Hearthstone Patch Notes 1.0.0.4944（Secrets only opponent turn / 60s reconnect）](https://eu.battle.net/hearthstone/en/blog/13154924/hearthstone-patch-notes-1004944-all-that-glitters-12-03-2014)
- [Hearthstone Top Decks · Should We Finally Be Allowed to Turn Off Animations?](https://www.hearthstonetopdecks.com/should-we-finally-be-allowed-to-turn-off-animations-in-hearthstone)
- [暴雪论坛 · Animation Delay Needs to Pause Timer](https://us.forums.blizzard.com/en/hearthstone/t/animation-delay-needs-to-pause-timer/135796)
- [暴雪论坛 · Discover cards not showing choices](https://us.forums.blizzard.com/en/hearthstone/t/discover-cards-not-showing-choices/39747)
- [旅法师营地 · 手速梗成真](https://www.iyingdi.com/tz/post/5228870)

### 游戏王
- [OCG Rule · 优先权](https://ocg-rule.readthedocs.io/zh_CN/2017.4/c03/%E4%BC%98%E5%85%88%E6%9D%83.html)
- [游戏王 DL Wiki · 卡片的效果（咒文速度/连锁）](https://wiki.biligame.com/ygodl/%E5%8D%A1%E7%89%87%E7%9A%84%E6%95%88%E6%9E%9C)
- [游戏王公式用语（8）· 错过时点](https://www.bilibili.com/read/cv585206)
- [TurnZero HQ · Yu-Gi-Oh Chains and Spell Speed](https://turnzerohq.com/yugioh/yugioh-chains)
- [9game · MD 设置翻译](https://www.9game.cn/wdsjd/8754707.html)
- [Out of Games · MD Activation Confirmation & Toggle](https://outof.games/realms/yugioh/guides/225-activation-confirmation-toggle-function-how-to-make-the-most-of-master-duels-prompts)
- [GameFAQs · MD 讨论](https://gamefaqs.gamespot.com/boards/326299-yu-gi-oh-master-duel/80220752)
- [Yugipedia · Talk:Missing the timing](https://yugipedia.com/wiki/Talk:Missing_the_timing)

### MTG
- [MTG Wiki · Timing and priority（引用 CR 117）](https://mtg.wiki/page/Timing_and_priority)
- [MTGO 官方 · Tips and Tricks](https://www.mtgo.com/getting-started/getting-started-tips-tricks)
- [MTGO 快捷键](https://www.youtube.com/watch?v=BoH-QbhBWMk)
- [ASAP BG to MTGA · Playing a match](https://sites.google.com/view/asap-bg-to-mtga/playing-a-match)
- [Draftsim · MTGA Keyboard Shortcuts](https://draftsim.com/mtg-arena-keyboard-shortcuts)
- [Flipside Gaming · MTGA Hot Keys](https://flipsidegaming.com/blogs/magic-blog/mtg-arena-hot-keys-and-using-the-interface)
- [MTGA Assistant · Match Playing Peculiarities](https://mtgaassistant.net/Article/MTG-Arena-Match-Playing-Peculiarities-Guide)
- [Draftsim · Slow Play in Magic](https://draftsim.com/mtg-slow-play)
- [Star City Games · Managing The Clock](https://articles.starcitygames.com/articles/managing-the-clock)
- [Culture of Gaming · MTG Priority Explained](https://cultureofgaming.com/mtg-priority-explained-passing-holding-and-table-shortcuts-that-cause-fights)

### 宝可梦 / Snap / LoR / 斗地主
- [Pokémon TCG Rules（官方 PDF）](https://www.pokemon.com/static-assets/content-assets/cms2/pdf/trading-card-game/rulebook/par_rulebook_en.pdf)
- [Play! Pokémon TCG Tournament Handbook（官方 PDF）](https://www.pokemon.com/static-assets/content-assets/cms2/pdf/play-pokemon/rules/play-pokemon-tcg-tournament-handbook-en.pdf)
- [SUPERJUMP · PTCG Live 新手 guide](https://www.superjumpmagazine.com/a-complete-beginners-guide-to-playing-pokemon-tcg-live)
- [Pokémon Zone · TCG Pocket timer](https://www.pokemon-zone.com/articles/tcg-pocket-timer)
- [MARVEL SNAP Help Center · Whose cards are revealed first](https://marvelsnap.helpshift.com/hc/en/3-marvel-snap/faq/38-whose-cards-are-revealed-first-during-a-turn)
- [Untapped.gg · How Priority Works in Marvel SNAP](https://blog.snap.untapped.gg/marvel-snap-wiki-how-priority-works)
- [LoL Wiki · LoR Round Timer](https://wiki.leagueoflegends.com/en-us/LoR:Round_Timer)
- [Mastering Runeterra · Priority](https://masteringruneterra.com/mastering-lor-priority)
- [Rock Paper Shotgun · LoR rounds](https://www.rockpapershotgun.com/how-legends-of-runeterras-rounds-work)
- [LoL Wiki · Spell (LoR)](https://leagueoflegends.fandom.com/wiki/Spell_(Legends_of_Runeterra))
- [IGN · LoR Review（auto-pass 可关）](https://za.ign.com/legends-of-runeterra/143578/preview/legends-of-runeterra-review-in-progress)
- [百度百科 · JJ 斗地主](https://baike.baidu.com/item/JJ%E6%96%97%E5%9C%B0%E4%B8%BB/5276376)
- [OtomeLife · 斗地主规则](https://otomelife.cn/t/doudizhu)

### 通用 UX
- [BGA Undo policy](https://en.doc.boardgamearena.com/BGA_Undo_policy)
- [ExodeUI · Undo vs Confirmation Dialogs](https://www.exodeui.com/learn/undo-instead-of-confirmation-dialogs)
- [Game Developer · A different take on turn timers](https://www.gamedeveloper.com/design/a-different-take-on-turn-timers)
- [Card-Forge Forge Wiki · Advanced Yield Options（auto-pass AI）](https://github.com/Card-Forge/forge/wiki/Advanced-Yield-Options/ai)
