# 目标与架构边界（《Skill Poker Cards》法式剧场剪纸音频、物理拟音与自适应配乐系统重构）

将《Skill Poker Cards（技能斗地主）》现有 `packages/client/` 中简陋的裸波形白噪声音效（`src/paper/sound.ts`），全面升级为一套与“**法式剧场 × 五色哑光立体剪纸 × 14 角色 P5 戏剧张力**”视觉水准相匹配的**专业级音频引擎、物理拟音体系与自适应轻爵士配乐系统**。

- **严格修改边界**：
  - 仅允许修改或新增 `packages/client/` 下的代码、样式与音频配置：
    - 核心音频模块：重构 `packages/client/src/paper/sound.ts`（推荐拆分为清晰的 `packages/client/src/paper/audio/` 子目录，包括 `engine.ts`、`bus.ts`、`synthBank.ts`、`sampleLoader.ts`、`bgmScheduler.ts`、`manifest.ts`，同时在 `src/paper/sound.ts` 保留兼容导出）；
    - 前端接入与控制：`packages/client/src/ui/gameApp.ts`、`packages/client/src/paper/vfx.ts`、`packages/client/index.html`、`packages/client/src/client-extras.css`、`packages/client/vite.config.ts`；
    - 采样热替换指南：新增 `packages/client/AUDIO_ASSETS.md`。
  - **严禁修改**：`packages/game-core/`、`packages/server/`、`characters/`、`research/`、`design/` 下的任何文件，以及任何游戏规则与联机协议。
- **声音美学统一法典（三类物理材质，绝不廉价）**：
  1. **实体纸桌 Foley**：厚卡纸弹动、扑克滑过毛毡桌布、指关节轻敲实木桌面、厚重铁剪刀双刃咬合剪纸、陶瓷/纸质筹码清脆碰撞、火漆印章沉闷压桌。
  2. **巴黎室内乐器**：拨弦低音提琴（Pizzicato / Walking Bass）、轻扫爵士鼓刷（Brushed Snare）、羽管键琴/钢片琴（Harpsichord / Celesta）、真实拨弦竖琴、克制的法式铜管短号与小军鼓。
  3. **禁止廉价电子音感**：严禁保留裸 `Math.random()` 刺耳白噪声滋滋声、干瘪电子表式单振荡器滴滴声、以及无节流多重叠音炸耳。

---

# 一、混合音频引擎与专业混音架构（`packages/client/src/paper/audio/`）

构建零重型外部依赖（纯 Web Audio API + TypeScript 严格模式）的 **「外部采样热覆盖优先 + 高品质预烘培/物理建模保底」** 混合引擎：

## 1. 四轨混音总线与声学空间处理（`bus.ts`）
- **主输出链**：`masterGain` → `DynamicsCompressorNode`（如 `threshold: -14dB, knee: 12, ratio: 4, attack: 0.004, release: 0.16`，彻底杜绝多音叠播削波刺耳）→ 轻柔软限幅（防止极端瞬态过载）→ `destination`。
- **四条独立子轨**：`sfx`（牌局物理拟音）、`ui`（轻量界面反馈）、`stinger`（大牌/技能戏剧乐句）、`bgm`（自适应背景配乐）。各轨音量与静音状态持久化到 `localStorage`（带安全 JSON/范围校验）。
- **共享小剧场短卷积混响（`ConvolverNode`）**：程序化生成约 `0.30s–0.38s`、带暖木色高频衰减的立体声早反射脉冲响应（IR），作为发送总线（Send Bus）供 `sfx`（wet `0.10–0.16`）与 `stinger`/`bgm`（wet `0.18–0.26`）按需混入，让全部声音处于同一个“法式剧场木桌”声学空间。
- **牌桌空间声像（`StereoPannerNode`）**：所有发声 API 支持可选 `seat?: "left" | "player" | "right" | "center"` 参数——左家偏左（`-0.52`）、右家偏右（`+0.52`）、己方与全局中心居中（`0`）。
- **Sidechain Ducking（BGM 自动闪避）**：触发 `bomb`、`rocket`、高优先级角色大招 Cut-In 或胜负 Fanfare 时，`bgm` 轨道在 `30ms` 内平滑压低 `-7dB`，维持 `320ms–480ms` 后平滑回弹，显著拉开打击乐纵深。

## 2. 真实性不变量：离线预烘培 + 物理建模保底 + 采样零代码热覆盖
- **杜绝“空壳采样器”与“无脑 404 请求”**：
  - `manifest.ts` 显式声明已注册的外部音频文件映射（支持 `.opus` / `.webm` / `.mp3` / `.wav` 与 `VITE_BASE_PATH` 拼接）。**未在清单中启用的 cue 绝不发起无意义的 `fetch`，确保控制台零 404 红字**；一旦后续用户在 `packages/client/public/audio/` 放入真实录音（如 Kenney Casino CC0、ElevenLabs 技能音效、Suno 循环 BGM）并在清单注册，引擎自动优先解码播放且继承同一套声像、变调、Round-Robin 与混响总线。
- **内置高质量保底合成库（`synthBank.ts`，开箱即达到高级桌面质感）**：
  - 在 `AudioContext` 解锁后，利用 `OfflineAudioContext` 异步预烘培核心高频物理采样池（不阻塞首屏交互），将原本的“单次粗糙白噪声”替换为真实物理声学模型：
    - **粉红/棕红噪声 + 多段共振峰瞬态塑形**：模拟厚卡纸折弯的空气脉冲、毛毡摩擦与木桌腔体共鸣（低频木箱共振 `110–180Hz` + 纸面中频脆击 `1.6–2.8kHz` + 极短空气尾音）；
    - **Karplus-Strong 真实拨弦算法**：用于大卫跳格顺子竖琴、拨弦低音提琴、朱迪斯/红王荆棘拨弦与胜利和弦；
    - **模态共振合成（Modal Synthesis）**：用非谐波金属/陶瓷共振峰叠加模拟老式铁剪刀双刃咬合、陶瓷筹码清脆碰撞、古铜铃铛与火漆重印。
- **Round-Robin 多变体 + 物理微扰**：
  - 发牌、选牌、出牌、过牌、筹码等高频拟音各内置 **4 个参数不同的变体 Buffer**，轮播强制不连续重复，并叠加 `playbackRate ∈ [0.96, 1.04]` 与增益 `±6%` 微扰，彻底消除机械复读感。
- **并发冲突仲裁器（Anti-Stacking Arbiter）**：
  - 维护 `45ms` 合并窗口与显式优先级（`rocket > bomb > settlement > hero_stinger > combo_special > card_play > ui`），彻底修复当前 `gameApp.ts` 触发 `slam` 与 `vfx.ts` 同时叠播 `cutin + stamp/bomb` 导致的破音与听觉打架问题。

---

# 二、交互语义拆分、动态音高爽感与 14 角色声纹

## 1. 彻底拆分滥用的交互音效（清理 `gameApp.ts` 中 20+ 处 `slide` 复读）
将所有 UI 与手牌操作按物理语义精准区分：
- `card_hover`：极轻的卡纸边缘掠过空气声（低电平、`55ms` 冷却节流，绝不吵闹）。
- `card_select`：**Balatro 式动态升调**——根据当前已选中手牌张数 `selectedCount`（1→8 张），按大调五声/半音阶轻微递进升高音高，每次抬牌清晰清脆。
- `card_deselect`：略沉、音高下行的卡纸落回声，与选中形成明暗听觉对比。
- `ui_tap` / `ui_tab`：干脆的纸签轻折声，用于选角、切模式、切换 `AUTO/ON/OFF`、查看角色详情等非手牌操作。
- `ui_invalid`：双响低沉闷木轻敲（搭配选牌非法/压不住桌牌的抖动与 Toast），明确传达“被拒绝”而非播放正常的 `slide`。
- `ui_warn`：二次确认（如首次点击投降）的克制低音提醒。

## 2. 牌局核心节奏与 Balatro 式动态音高递进（Juice）
全部绑定 `packages/client/src/ui/gameApp.ts` 与 `packages/client/src/paper/vfx.ts` 的真实事件与席位方向：
- **发牌连珠（`DEALT`）**：随发牌动画节奏连续触发 8–12 声错峰递增音高的高速弹纸音（并配一次前导洗牌刷音），不再只干巴巴响一声 `riffle`。
- **出牌力度分级（`CARDS_PLAYED`）**：按牌型体量自动分档——单张轻弹、对子双叠拍桌、三带厚实沉拍、四带二四柱重压；压过上家牌时叠一层极轻的清脆“盖压”高频瞬态。
- **长牌型音阶爬升**：
  - 顺子（`straight`）与连对（`double_straight`）：按出牌张数逐张爬升明亮大调五声音阶 + 卡纸疾驰尾流；
  - 飞机（`airplane*`）：多普勒纸翼掠空声像移动（从出牌席位扫向对侧）+ 折纸机翼振颤；
  - 炸弹（`bomb`）与王炸（`rocket`）：严格对齐 `vfx.ts` 的 `50ms` / `80ms` Hit-Stop 顿帧（蓄力瞬间短促吸气静默 → 低频剧场定音鼓 Sub-drop + 纸张撕裂爆响 + 爵士高张力铜管和弦），并随当前 `multiplier` 档位增强叠加筹码爆发与高频亮度。
- **叫分、加倍与倍率递进（`BID_PLACED` / `DOUBLE_CHOSEN` / `LANDLORD_DECIDED` / `LONG_COMBO_SURGED`）**：
  - 不叫为轻敲桌面；`1分 → 2分 → 3分` 与 `×2 → ×4` 按上行三和弦逐级升调，定地主加冕奏响短促华丽的王冠铜管+铃铛 Fanfare，倍率飙升时同步叠加热闹的筹码叮当声。
- **残局张力与倒计时**：
  - 剩余 1–2 张警报（`playLowCardAlert`）：克制但醒目的剧场钟琴双敲；
  - 凯撒/质疑等响应窗口最后 `2s` 脉冲预警：每秒 1 声温润的木质节拍器/低沉心跳滴答（仅最后 2 秒，不制造开窗即焦躁）。
- **胜负结算乐句（`playRoundSettlement`）**：
  - 胜利：1.6s 欢快法式剧场大调铜管 + 竖琴上行琶音 + 筹码雨；
  - 失败：1.3s 俏皮戏谑的下行半音低音提琴叹息 + 纸牌合拢声。

## 3. 14 位巴黎正典角色「五大声纹家族」签名音效
严格覆盖 `packages/game-core/src/characters.ts` 全部 14 名可玩角色，在 `vfx.ts` 各技能演出中替换掉千篇一律的 `cutin + stamp/bell`：
1. **帝国铜管与铁刃组**：
   - **♦K 凯撒（`caesar`）**：重铁剪刀就位轻响 → 两段式金属刃咬合剪断厚卡纸 + 清越刀锋余震；AI 触发 `REACTION_HESITATED` 时播 `0.45s` 轻微刀锋开合又收起的试探音。
   - **♥K 查理（`h_k_charles`）**：重型火漆印章沉闷砸桌 + 庄严帝国铜管四度敕令号角。
   - **♣K 亚历山大（`c_k_alexandre`）**：利落剑锋横扫清墩斩击 + 铜钹收束。
2. **冲锋军鼓与烈焰逆转组**：
   - **♥J 拉海尔（`lahire`）**：觉醒触发法式小军鼓滚奏 + 冲锋短号；双接状态推进（`1/2 → 2/2`）与炸弹破除各有清晰高低反馈。
   - **♦J 赫克托（`d_j_hector`）**：焚烧废牌的厚纸炽燃呼啸 + 升阶炽热低频冲击。
   - **♠J 奥吉尔（`s_j_ogier`）**：革命发动时的反向抽吸倒放感 Swoosh + 秩序上下颠倒的八度反转和弦（解除时反向还原）。
3. **竖琴、密文与剪纸工艺组**：
   - **♠K 大卫（`s_k_david`）**：Karplus-Strong 真实竖琴跳音琶音（与跳格牌点数精确对应）。
   - **♣Q 阿金尼（`c_q_argine`）**：精密密码锁齿轮咔嗒 + 钢片琴晶莹回响（复制字母牌入手时奏响清脆单音）。
   - **♦Q 拉结（`d_q_rachel`）**：三张剪纸刷开折扇声 + 选中拼贴卡入牌组的清脆粘合拍。
   - **♣J 兰斯洛特（`c_j_lancelot`）**：集齐红/黑/混三色渐进共鸣钟琴 + 纹章同色封印落锁声。
4. **蔷薇荆棘与智计伏兵组**：
   - **♠Q 帕拉斯（`s_q_pallas`）**：暗置陷阱的隐秘机械轻扣 + 伏兵触发时的弹匣弹开夺权声 + 解除时的松弛卸力声。
   - **♥Q 朱迪斯（`h_q_judith`）& 大王（`joker_red`）**：带刺蔷薇绷弦轻抽 + 反夺/反塞牌的俏皮反向拨弦。
5. **剧场诡诈小丑组**：
   - **小王（`joker_black`）**：暗扣牌时的低语滑音拨弦；质疑揭晓前短促悬念鼓点 → 撒谎被抓触发滑稽剧场大鼓+下降滑哨，说真话反杀触发清脆嘲讽铃铛与禁出封印。

---

# 三、自适应法式剧场轻爵士 BGM 与克制混音 UI

## 1. 自适应实时爵士音序器（`bgmScheduler.ts`，支持外部循环音频无缝接管）
- 采用 Web Audio **Lookahead Scheduler**（`25ms` 定时器前瞻 `120ms` 精确排程 `audioContext.currentTime`，严禁直接用 `setInterval` 触发发声导致卡顿漂移），演奏一首轻量优雅、不抢戏的法式桌游轻爵士循环（约 `104–112 BPM`，暖色拨弦低音提琴 Walking Bass + 极轻刷鼓 + 羽管键琴/钢片琴稀疏切分和弦）。
- **三态平滑过渡**（根据真实游戏状态自动切换，采用 `linearRampToValueAtTime` 平滑过渡，绝不生硬切断）：
  - `lobby`（选角/联机大厅）：舒缓慵懒、高频柔和；
  - `table`（常规对局）：明快有律动、中低频温暖托底，留足中高频空间给牌局拟音；
  - `tension`（触发条件：任意席位手牌 `≤ 3` 张、当前倍率 `≥ ×8`、奥吉尔革命激活、或进入主动响应窗口）：提亮滤波截止频率 + 无缝淡入紧凑切分鼓刷/高频律动层，拉高决胜期紧张感。
- **页面生命周期友好**：监听 `document.visibilitychange`，标签页切至后台时自动 `300ms` 淡出并挂起 BGM 调度器，切回前台平滑恢复。

## 2. 极简五色哑光剪纸混音条（零视觉侵占）
- 完整保留顶部 `#audio-button` 铃铛按钮的**单击一键总静音/恢复**功能与现有外观（新增键盘 `M` 键静音快捷键，输入框聚焦时自动忽略）。
- 在铃铛旁增加一个极克制的剪纸风格展开触发器（或铃铛悬停/长按/右侧小调音徽标展开），弹出轻量 `#audio-mixer` 纸卡面板（严格使用现有五色哑光变量 `--card / --ink / --blue / --red / --mint` 与 `#layer` 投影，**绝不使用发光渐变或大弹窗**），包含：
  - `总音量`、`牌局音效 (SFX)`、`剧场配乐 (BGM)` 三个精细滑块 + 一键「仅关配乐」切换；
  - 滑块拖拽 `SFX` 释放时播放一声轻巧测试音（`ui_tap`），点击面板外或按 `Escape` 即刻收起。

---

# 四、技术防坑守卫（Do-Not-Break Guards）

1. **TypeScript 严格纪律**：沿用仓库 `strict: true` 与 `noUncheckedIndexedAccess: true`，零 `any`、零无守卫 `as` 强转；`localStorage` 读写包裹 `try/catch`（兼容隐私模式）。
2. **浏览器 Autoplay 与节点零泄漏**：
   - 用户首次手势前绝不抛异常或刷警告；首次手势解锁 `AudioContext` 后自动初始化预烘培缓冲并平滑淡入 BGM；
   - 所有一次性 `AudioNode`（振荡器、BufferSource、Filter、Gain、Panner）在 `onended` 时必须完整 `disconnect()`，避免长局内存泄漏或声卡杂音。
3. **零外部失效 URL & 零控制台 404**：严禁在代码里硬编码第三方 CDN 音频地址；外部采样采用显式清单注册机制，默认打包后离线本地即可完整发声，控制台零 404 / 零报错。
4. **视觉零退化与单屏约束**：`#audio-mixer` 收起时对原始界面零改动；展开时在 `1440×900` 与 `1280×720` 下均不遮挡手牌扇区、顶部倍率章与选角立绘，单屏零滚动条。
5. **调试与试听钩子**：暴露受控的只读/试听句柄（如 `?sandbox=1` 下或 `window.__SKILL_POKER_AUDIO__`）支持触发任意 cue、切换 BGM 状态与查看活跃节点/总线电平状态，方便回归测试与调音。

---

# 五、交付清单与自检核验（Verification）

交付前必须全部运行通过并逐项确认：
1. **构建与类型检查**：执行 `pnpm -r typecheck` 与 `pnpm -r build`，确保 0 错误；验证 `VITE_BASE_PATH="./"` 相对路径构建下音频资源路径解析正确。
2. **音频引擎核心逻辑单测**：为可纯测逻辑补充测试（Vitest 或独立测试脚本）并全部通过：
   - 并发仲裁器优先级去重（`45ms` 内 `slam` + `cutin` + `bomb` 不会重复叠爆）；
   - Round-Robin 连续抽取不重复与微扰边界校验；
   - 动态音高递进公式与 `localStorage` 损坏数据安全回退。
3. **真实浏览器端到端实测**（启动 `packages/client` 访问 `http://localhost:5173` 及 `?sandbox=1`）：
   - 解锁后核验 `AudioContext.state === "running"`，且 BGM 调度器随 `character_select → turn_play → tension` 正常切态；
   - 实际走通：选角 → 发牌连珠 → 手牌悬停/多选升调/取消降调 → 非法牌型闷敲提示 → 叫分/加倍 → 顺子/大卫竖琴/飞机/炸弹/王炸 → 凯撒剪牌与犹豫 → 拉海尔觉醒 → 胜负结算；
   - 测试顶部铃铛一键静音、展开 `#audio-mixer` 调节 SFX/BGM 音量、刷新页面后偏好持久化，以及 `1440×900` 与 `1280×720` 视口下零重叠、零滚动条；
   - 全程浏览器控制台 **0 Error、0 Warning 音频报错、0 网络 404**。
4. **资产扩展文档**：在 `packages/client/AUDIO_ASSETS.md` 中交付完整的 cue 命名清单、推荐目录结构、CC0 免费素材来源（如 Kenney Casino Audio / Freesound）与可直接复用的 ElevenLabs SFX / Suno BGM 生成提示词，确保后续放入真实录音文件即可一键生效。
