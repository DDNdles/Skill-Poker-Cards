# 目标与修改边界（《Skill Poker Cards》去电子化重构：真实采样优先 + 桌面物理质感 + 触发与响度修复）

将 `packages/client/` 当前仍带明显“电子琴/门铃/水滴/红白机合成感”的纯程序化音效（`src/paper/audio/`），重构为一套**以真实录音采样（CC0 Foley + 干声物理/原声乐器采样）为主力、Web Audio 仅负责混音/变调/声像/分层的法式哑光纸桌音效系统**，同时修复现有 `vfx.ts` 抢占吃音、`SynthBank` 弯音失真与全游戏响度倒挂问题。

- **严格修改边界**：
  - 仅允许新增或修改 `packages/client/` 下的文件：
    - 真实采样资产目录：`packages/client/public/audio/sfx/*.ogg`（桌面单发 Foley 与打击乐）及 `packages/client/public/audio/instruments/{harp,brass,pizzicato}/*.ogg`（少量多音高真乐器锚点采样，由 Vite 自动复制到 `dist/audio/`）
    - 依赖配置：`packages/client/package.json`（允许新增轻量本地采样器库 `smplr`）
    - 音频引擎模块：`packages/client/src/paper/audio/`（`manifest.ts`、`sampleLoader.ts`、`instrumentBank.ts`、`engine.ts`、`bus.ts`、`synthBank.ts`、`arbiter.ts`、`logic.ts`、`types.ts`）与兼容门面 `packages/client/src/paper/sound.ts`
    - 触发接入层：`packages/client/src/paper/vfx.ts`、`packages/client/src/ui/gameApp.ts`
    - 资产台账文档：`packages/client/AUDIO_ASSETS.md`
  - **严禁修改**：`packages/game-core/`、`packages/server/`、`characters/`、`research/`、`design/` 下的任何文件，以及任何游戏规则、联机协议或现有 UI 布局。
  - **保持无 BGM 设计**：仓库已在既有提交中明确移除 BGM（保留双滑块 `#audio-mixer` 仅控主音量与音效）；**不要重新引入 BGM 音序器或新增配乐滑块**。
  - **执行范围说明**：本任务交付后将由外部独立完成构建、单测、浏览器端到端及音频渲染试听验收；执行时请专注高质量资产获取/处理与代码实现，无需执行测试套件、构建核验或浏览器验证流程。

---

# 一、真实性不变量：采样资产来源（含三大开源仓库）与标准化管线

## 1. 强制要求：真实 `.ogg` 采样作为默认主力，严禁交出空 `AUDIO_ASSET_MANIFEST`
- **指定核心开源来源（全 CC0 / MIT，零版权风险、免登录）**：
  1. **真乐器与交响打击母带（100% CC0）—— `sgossner/VSCO-2-CE` & `sgossner/VCSL`**：
     - `https://github.com/sgossner/VSCO-2-CE`：按需抽取真实录音棚 WAV——`/Strings/Harp/`（真竖琴单音，给大卫与长顺子）、`/Strings/` Pizzicato（真拨弦提琴，给胜负/小丑/朱迪斯）、`/Brass/` Horn & Trumpet（真圆号/小号，给地主加冕/查理/拉海尔）、`/Percussion/Timpani/` 与 `/Percussion/` & `/VSCO 1 Percussion/`（真定音鼓、小军鼓/鼓刷、木块、钟琴/铃铛，给炸弹/王炸/拉海尔/残牌警报）。
     - `https://github.com/sgossner/VCSL`（Versilian Community Sample Library 扩展）：按需补齐额外真木敲、金属/钟琴敲击、特色拨弦与戏剧打击乐。
     - **提取纪律**：仅按需拉取/稀疏下载所需单个 WAV 到系统临时目录做 `ffmpeg` 转换，**严禁将整个 `VSCO-2-CE` / `VCSL` 仓库或未压缩大 WAV 提交进本项目工作区**。
  2. **本地多音高真乐器采样引擎（MIT）—— `danigb/smplr`**：
     - 仓库：`https://github.com/danigb/smplr`（在 `packages/client` 安装 `smplr`）。
     - **严禁使用 `smplr` 默认拉取外部 CDN（如 `smpldsnds`）的内置预设**！仅使用 `smplr` 的本地自定义 **`Sampler`**，通过 `baseUrl` 指向本地 `packages/client/public/audio/instruments/` 目录（经 `import.meta.env.BASE_URL` 拼接），驱动上述从 `VSCO-2-CE` / `VCSL` 精选转换的 3 组轻量真乐器锚点 `.ogg`（每组仅需 4–6 个代表音高，总计仅 ~250–400 KB）：
       - `instruments/harp/`（真竖琴 5–6 个跨八度锚点音）
       - `instruments/brass/`（真法式圆号/短号 4–5 个锚点音）
       - `instruments/pizzicato/`（真拨弦弦乐 4–5 个锚点音）
     - 所有 `smplr` `Sampler` 输出必须路由到现有 `AudioBusSystem`（`destination` 接入 `stinger` 总线或独立声像节点），统一接受主音量、静音、压缩器、软限幅器与短木屋混响控制。
  3. **桌面实体纸桌 Foley（100% CC0）**：
     - 从官方 CC0 素材包获取真实桌面录音：Kenney `Casino Audio`、`Interface Sounds`、`Impact Sounds`、`RPG Audio`，以及 Freesound / Wikimedia Commons / OpenGameArt 的 `CC0 1.0` 实录（补齐铁剪刀剪卡纸、厚纸撕裂、火漆印章砸木桌、怀表滴答），统一存入 `packages/client/public/audio/sfx/`。
  - **二次声学加工原则**：允许使用 `ffmpeg` 对**真实录音素材**做裁剪、滤波、变速、轻微叠层或倒放以构造复合戏剧音效（例如铁剪叠真纸撕裂、定音鼓叠牌堆拍桌），**严禁使用正弦波/三角波/锯齿波脚本生成 `.ogg` 冒充真实采样**。
  - 若受环境网络限制导致少数特殊 Foley 无法直接抓取 CC0 实录，必须先完成全部可得素材并注册到 `manifest.ts`，同时在 `packages/client/AUDIO_ASSETS.md` 中为缺口条目列出精确文件名、时长、响度目标、Freesound CC0 检索词与可直接粘贴使用的 ElevenLabs SFX 干声提示词（严禁引入任何失效 URL）。

## 2. 统一 `ffmpeg` 预处理规格（仓库内 `video/node_modules/ffmpeg-static` 已内置可用 `ffmpeg`）
所有放入 `packages/client/public/audio/` 的 `.ogg` 文件必须经过一致的音频标准化处理，控制 `sfx/` + `instruments/` 总包体在 **~0.8 MB – 2.0 MB**：
- 编码：`libvorbis -q:a 4` 或 `libopus -b:a 64k`（`.ogg` 容器，优先 `libvorbis` 以确保浏览器 `decodeAudioData` 与 `smplr` 100% 跨平台兼容），采样率 `44100 Hz`；
- 声道：**需要席位声像定位的桌面单发拟音一律导出单声道（`-ac 1`）**，由运行期 `StereoPannerNode` 精确摆位；全局大高潮（炸弹/王炸/胜负/加冕）可用立体声（`-ac 2`）；`instruments/` 多音高锚点音导出单声道即可（省体积且便于声像摆位）；
- **强制去头尾静音**：使用 `silenceremove` 裁掉开头静音（前置延迟 `< 5 ms`，确保点击与乐器触发零滞后），结尾做 `10–30 ms` 平滑淡出避免爆音（click/pop）；
- **按四级响度阶梯归一化峰值**（杜绝“点牌比放大招响 19 dB”的倒挂）：

| 响度档位 | 目标峰值 | 包含资产路径（`public/audio/`） | 时长范围 | 声道 | 语义用途 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **L1 极轻界面** | `-20 ~ -18 dBFS` | `sfx/card-hover-01..03.ogg`、`sfx/ui-tap-01..02.ogg`、`sfx/tick-watch-01..02.ogg` | `40–95 ms` | Mono | 手牌悬停轻擦、按钮/纸签轻点、倒计时最后 2s 怀表滴答 |
| **L2 牌桌日常** | `-13 ~ -10 dBFS` | `sfx/card-flick-01..04.ogg`、`sfx/card-slide-01..03.ogg`、`sfx/card-slam-01..03.ogg`、`sfx/wood-knock-01..02.ogg` | `60–260 ms` | Mono | 选/退牌、发牌连珠、单/多张出牌、过牌、不叫、非法操作双敲、切页 |
| **L3 事件与技能** | `-8 ~ -5 dBFS` | `sfx/chip-clink-01..03.ogg`、`sfx/scissors-snip-01..02.ogg`、`sfx/scissors-open-01.ogg`、`sfx/paper-rip-01..02.ogg`、`sfx/wax-stamp-01..02.ogg`、`sfx/latch-click-01..02.ogg`、`sfx/bell-theatre-01.ogg` | `80–550 ms` | Mono | 叫分/加倍/倍率筹码、凯撒剪牌与犹豫、撕纸/焚烧/革命、火漆印章、帕拉斯/阿金尼机关、残牌提示 |
| **L4 戏剧高潮 & 乐器锚点** | `-4 ~ -1.5 dBFS`（乐器锚点统一 `-6 dBFS`） | `sfx/snare-roll-01.ogg`、`sfx/bomb-impact-01.ogg`、`sfx/rocket-impact-01.ogg`；及 `instruments/harp/*.ogg`、`instruments/brass/*.ogg`、`instruments/pizzicato/*.ogg`（由 `smplr` 本地加载，必要时也可直接导出 `sfx/harp-gliss-01.ogg` 等单发母带） | 单发 `400–1300 ms`；锚点 `500–1600 ms` | Stereo / Mono | 拉海尔军鼓、炸弹/王炸定音鼓撞击；大卫真竖琴、查理/地主加冕真圆号、胜负/小丑/朱迪斯真拨弦与沙龙收束 |

---

# 二、音频引擎去电子化重构（`packages/client/src/paper/audio/`）

## 1. 彻底清除“AI 叮叮咚咚”与物理失真合成代码
在 `engine.ts` 与 `synthBank.ts` 中执行以下硬删除与重写：
1. **删除日常交互里的乐音振荡器**：
   - `card_select` / `card_deselect`：**完全移除 `PENTATONIC` 三角波 `playTone` 叠加**（原 `engine.ts#L308-L309`）；改为纯播放 `card-flick` 真实样本，仅通过轻微材质变速制造 *Balatro* 式递进手感：选中第 `n` 张时 `playbackRate = min(1.28, 1 + (n - 1) * 0.032)`（每张温和递增约 `+3.2%`，替换掉原 `logic.ts#L71-L76` 跨 16 半音的夸张跳变），取消选中用 `0.89` 速率轻放且音量略降 `20%`。
   - `deal`：**完全移除每 3 张插播的 `PENTATONIC` 三角波“叮”**（原 `engine.ts#L415-L418`）；改为 `card-slide` 洗牌前导 + `8–12` 声错峰 `card-flick`（依次轻扫 `left → player → right` 声像，速率由 `0.94` 平滑升至 `1.12`）。
2. **彻底删除廉价振荡器方法**：
   - **删除 `playModal`**（原 9 振荡器电子门铃 `[1, 2.01, 3.94]`）、**删除 `playBrass`**（原无滤波红白机锯齿波）、**删除 `playKarplusStrong`**（原尖锐塑料 MIDI 拨弦）。
   - **删除孤立正弦/三角扫频**：移除 `pass` 里的 `215→88 Hz` 电子下滑音、`rocket` 里的 `300→1170 Hz` 街机警报扫频、`countdown` 里的 `132→94 Hz` 电子嘟声、以及 `playCaesarHesitation` 里的 `1760 Hz` 高频正弦蜂鸣。
3. **修复 `SynthBank` 兜底物理模型（`synthBank.ts`）**：
   - 兜底烘焙库仅在外部样本加载完成前或极端解码失败时短暂生效。
   - **严禁给非鼓膜材质加向下弯音振荡器**（彻底删除 `synthBank.ts#L92-L116` 中导致 `scissors` / `ceramic` / `woodTap` 发出“卡通水滴/激光 biu”声的 `bodyHz → bodyHz * 0.68` 全局弯音逻辑）。
   - 兜底纹理只保留**短瞬态多频段整形噪波 + 极短无弯音阻尼敲击**（`woodTap`/`waxSeal` 使用 `< 45 ms` 闷木共振脉冲，`scissors`/`ceramic` 使用高频窄带瞬态擦击而非音高下滑），宁可朴素干脆也绝不发出电子嘀嘟声。

## 2. 样本优先加载与按语义映射（`manifest.ts` / `sampleLoader.ts` / `engine.ts`）
- **`manifest.ts` 注册完整样本表**：按需支持将底层素材键（如 `card_flick`、`card_slide`、`card_slam`、`wood_knock`、`chip_clink`、`scissors_snip`、`scissors_open`、`paper_rip`、`wax_stamp`、`latch_click`、`bell_theatre`、`snare_roll`、`harp_gliss`、`bomb_impact`、`rocket_impact`、`fanfare_landlord`、`round_win`、`round_loss` 等）与全部 `PaperSoundName` 清晰映射，并保持 `resolveAudioAssetUrl` 基于 `import.meta.env.BASE_URL` 拼接，兼容默认 `/` 与 `VITE_BASE_PATH="./"`。
- **提前预拉取（消除首击回退）**：在 `SampleLoader` 中拆分 `prefetchBytes()`（页面初始化或空闲时即可静默 `fetch` 注册文件的 `ArrayBuffer`，不依赖 `AudioContext` 解锁）与 `decodeAll(context)`（首次手势解锁 `AudioContext` 时立即并发 `decodeAudioData`），确保首局几乎零延迟命中真实采样。
- **核心牌局与交互语义重设计（90% 物理材质干声 + 10% 克制原声乐器）**：
  - `card_hover`：`card-hover` Round-Robin（低音量、`55 ms` 节流）。
  - `ui_tap` / `ui_tab` / `ui_invalid` / `ui_warn`：`ui-tap` 干脆纸签轻点 / `card-slide` 短刷 / `wood-knock` 双声低沉闷敲（间距 `85 ms`，第二声降速率至 `0.86`）/ `wood-knock` 单声沉叩。
  - `card_play`：按出牌张数分层组合真实样本——`1` 张：`card-flick`；`2` 张：间隔 `22 ms` 双 `card-flick` + 轻 `card-slam`；`3–4` 张：`card-slam` + `card-flick`；`5+` 张：`card-slam` + `card-slide`；压过上家（`coversTableCard`）仅叠一层低电平高转速（`1.18x`）`card-flick` 边角压牌瞬态。**移除 `playCardPlayVoices` 内对 `straight`/`airplane` 的重复调用**（交由 `vfx.ts` 的 `playCombo` 统一触发，避免同一步双播）。
  - `pass`：干脆柔和的 `wood-knock` 单敲（无任何电子音尾）。
  - `bid_0..6` 与 `DOUBLE_CHOSEN`：扩展 `playBid(bid, seat)` 原生支持 `0–6` 档叫分——`0` 分播单声 `wood-knock`；`1–6` 分播 `chip-clink` 真实筹码叠落（1–2 分 1 枚，3–4 分 2 枚错峰 `55 ms`，5–6 分 3 枚急促叠落 + 底层 `wax-stamp` 重落），速率随分值从 `0.94` 平缓升至 `1.22`；加倍 `×2 / ×4` 复用筹码叠落，彻底告别门铃三和弦。
  - `combo_straight` / `straight`：按张数（`5–10` 步）错峰 `34 ms` 连续播放 `card-flick` 形成纸牌多米诺瀑布（速率 `0.90 → 1.24`）+ `card-slide` 托底；仅当张数 `≥ 7` 时在尾部通过本地 `smplr` 真竖琴采样器轻叠 3–4 音上行泛音。
  - `harp`（大卫跳格顺子）：使用本地 `smplr` 真竖琴采样器（`VSCO-2-CE` 真竖琴锚点音）按 `cardCount` 错峰 `48 ms` 弹奏温暖真实的大调跳音琶音 + 轻巧 `card-flick` 跳步，彻底替代塑料感的 Karplus-Strong。
  - `combo_airplane` / `plane`：`paper-rip` + `card-slide` 沿 `fromSeat → toSeat` 平滑移动 `StereoPannerNode`（`0.38 s`）。
  - `bomb` / `rocket`：对齐 `vfx.ts` 的 `50 ms` / `80 ms` 顿帧节奏——先 `45 ms` 极短倒放 `paper-rip` 吸气，再精准落点播放真定音鼓/重击 `bomb-impact` / `rocket-impact` + 本地 `smplr` 真圆号低音短促和弦重音 + 按 `multiplier` 档位叠 `1–2` 声高能 `chip-clink` 飞溅（彻底告别锯齿波与警报扫频）。
  - `low_card_alert`：剩余 `2` 张单敲一声温润 `bell-theatre`，剩余 `1` 张间隔 `140 ms` 双敲（音量严格受控在 L3，绝不刺耳）。
  - `countdown`：单声干脆怀表滴答 `tick-watch`。
  - `playCaesarHesitation`：仅播 `scissors-open` + 间隔 `160 ms` 轻声 `scissors-snip`（速率 `0.85`、低增益），彻底去掉高频正弦蜂鸣。
  - `landlord_fanfare` / `round_win` / `round_loss`：使用本地 `smplr` 真乐器组（`VSCO-2-CE` 真圆号 + 真竖琴 + 真拨弦提琴）按克制的法式室内乐短乐句排程，并叠入真实桌面质感——`landlord_fanfare` 为短促辉煌的真圆号三连音加冕 + `bell-theatre`；`round_win` 为 1.4s 明快真圆号+真竖琴上行收束 + 散落 `chip-clink`；`round_loss` 为 1.2s 俏皮克制的真拨弦提琴（Pizzicato）下行叹息 + 纸牌合拢 `card-slide`。

## 3. 14 角色「五大真实材质声纹」编排（全部由本地真实 `.ogg` 母带与本地 `smplr` 真乐器组合，零振荡器）
在 `playHeroSignature(characterId, now, seat, intensity)` 中严格覆盖全部 14 名角色，通过母带组合、时间错峰、速率微调与低通着色区分性格：
1. **帝国铁刃与火漆组**：
   - `caesar`：`scissors-snip` + `55 ms` 后 `paper-rip`（干脆剪断厚卡纸）；
   - `h_k_charles`：`wax-stamp` 重印 + `50 ms` 后本地 `smplr` 真圆号庄严四度敕令短号（两音，克制浑厚）；
   - `c_k_alexandre`：高速 `paper-rip` 横斩（`1.15x`）+ `75 ms` 后清脆 `scissors-snip` 刃鸣收束。
2. **冲锋军鼓与烈焰逆转组**：
   - `lahire`：`snare-roll`（`VSCO-2-CE` 真小军鼓）冲锋滚奏 + 本地 `smplr` 真圆号短促上扬冲锋音 + `wax-stamp` 落点；
   - `d_j_hector`：`paper-rip` 撕燃 + `40 ms` 后低沉定音鼓 `bomb-impact`（低通截断、适中增益）；
   - `s_j_ogier`：倒放 `paper-rip` 空间抽吸 + `90 ms` 后 `card-slam` 与真拨弦提琴八度反转落位。
3. **竖琴、密文与折纸工艺组**：
   - `s_k_david`：本地 `smplr` 真竖琴（`VSCO-2-CE`）清亮五音短琶音；
   - `c_q_argine`：`latch-click` 双声密文落锁（`0 ms`、`75 ms`）+ 极轻 `bell-theatre`；
   - `d_q_rachel`：`card-slide` 折扇展开 + 双声错峰 `card-flick` 剪纸拼贴；
   - `c_j_lancelot`：`wax-stamp` 纹章落印 + `latch-click` 封印锁扣 + 真圆号极短单音余韵。
4. **荆棘伏兵与反夺组**：
   - `s_q_pallas`：`latch-click` 隐秘机关弹开 + `scissors-snip` 利落截断；
   - `h_q_judith` / `joker_red`：快速 `paper-rip` 反抽 + 本地 `smplr` 真拨弦提琴俏皮上挑双音（`joker_red` 叠一声干脆 `card-slide` 反转气流）。
5. **剧场诡诈小丑组**：
   - `joker_black`：低速 `card-slide`（`0.82x` 暗扣悄声）+ 本地 `smplr` 真拨弦提琴戏谑三全音/半音双拨 + `wood-knock`。

## 4. 混音总线与仲裁器修复（`bus.ts` / `arbiter.ts` / `logic.ts`）
- **柔化混响脉冲（`bus.ts`）**：无 BGM 环境下裸噪波混响容易发“嘶”。将 `createTheatreImpulse` 时长缩短至 `0.18–0.24 s`，强化高频阻尼（更低一阶低通系数、更温和早反射），并将默认湿声发送（`TRACK_WET`）下调为 `sfx: 0.06`、`ui: 0.03`、`stinger: 0.12`，让实录干声保持贴耳温润的木桌近场感。
- **分层仲裁，消除操作延迟与吃音（`arbiter.ts` / `logic.ts`）**：
  - 对高频即时操作（`card_hover`、`card_select`、`card_deselect`、`ui_tap`、`ui_tab`、`ui_invalid`、`ui_warn`、`countdown`）改为 **`0 ms` 立即触发**，不进入 `45 ms` 延迟队列，彻底消除点牌粘滞感；
  - 仅对多系统并发事件（`card_play`、`combo_*`、`hero_stinger`、`stamp`、`cut`、`bell`、`bomb`、`rocket`、`landlord_fanfare`、`round_*`）保留 `35–45 ms` 合并窗口；
  - **修复 `cutin` 优先级倒挂**：将 `CUE_PRIORITY.cutin` 从 `72` 下调至 `45`（低于 `stamp(64)`、`cut(62)`、`bell(54)`、`card_play(50)`、`hero_stinger(84)`），彻底杜绝 `cutin` 吞掉真实技能动作音；同时 `cutin` 自身改播轻度 `paper-rip` 翻页声，不再发双音门铃。

---

# 三、修复 `vfx.ts` 与 `gameApp.ts` 的冗余双播与声像缺失

逐一清理以下既有触发缺陷，确保每次动作**只发 1 组准确且带席位声像的声音**：
1. **`packages/client/src/paper/vfx.ts`**：
   - 清理所有无意义的 `PaperSound.play("cutin")` 成对冗余调用并按语义替换（均传入 `{ seat: side }`）：
     - `playBid`（`bid >= 5`）：删掉 `cutin` + `stamp`（高分加厚由 `PaperSound.playBid(bid, side)` 内部统一处理）；
     - `playLandlordDecided`：删掉 `cutin` + `bell`（`gameApp.ts` 已触发 `landlord_fanfare`）；
     - `playLaHireAwakened` → `PaperSound.playHeroStinger("lahire", side)`；
     - `playCaesarCut` → 删掉 `cutin`，仅保留 `PaperSound.play("cut", { seat: side })`；
     - `playArgineAwakened` → `PaperSound.playHeroStinger("c_q_argine", side)`；`playArgineLetterAdded` → `PaperSound.play("ui_tap", { seat: side })`（或 `latch-click` 语义 cue）；
     - `playPallasTrapTriggered` → `PaperSound.playHeroStinger("s_q_pallas", side)`；`playPallasTrapDisarmed` → `PaperSound.play("ui_tab", { seat: side })`；
     - `playOgierRevolution` → `PaperSound.playHeroStinger("s_j_ogier", side)`；
     - `playLancelotAwakened` / `playLancelotColorLock` → `PaperSound.playHeroStinger("c_j_lancelot", side)` / `PaperSound.play("stamp", { seat: side })`；
     - `playAlexandreClear` → `PaperSound.playHeroStinger("c_k_alexandre", side)`；
     - `playRachelDrawn` → `PaperSound.playHeroStinger("d_q_rachel", side)`；`playRachelPicked` → `PaperSound.play("card_play", { seat: side, cardCount: pickedCount })`；
     - `playHectorBurn` → `PaperSound.playHeroStinger("d_j_hector", side)`；
     - `playDirectionReversed` → `PaperSound.playHeroStinger("joker_red", side)`；
     - `playBluffPlayed` → `PaperSound.playHeroStinger("joker_black", side)`；`playBluffResolved` → 删掉 `cutin`，撒谎被抓播 `PaperSound.play("bomb", { seat: side, multiplier: 1 })`、说真话反杀播 `PaperSound.play("stamp", { seat: side })`（或清脆 `bell`）；
     - `playJudithSnatch` → `PaperSound.playHeroStinger(characterId, judithSide)`；
     - `playCharlesDecree` → `PaperSound.playHeroStinger("h_k_charles", side)`。
   - 补齐缺失的 `seat` 参数：`playPass(side)` 传 `{ seat: side }`、`playFourWithTwo(side?)` 传 `{ seat: side ?? "center" }`、`playTrickCleared()` 传 `{ seat: "center" }` 并使用 `card-slide` 轻风拂桌音。
2. **`packages/client/src/ui/gameApp.ts`**：
   - 在客户端启动初始化处触发 `SampleLoader` 预拉取（无需等待点击解锁即可预热二进制字节流，解锁后瞬时解码）；
   - 检查 `DOUBLE_CHOSEN` 与 `BID_PLACED` 调用，统一使用 `PaperSound.playBid` 或清晰筹码 cue；
   - 保持 `window.__SKILL_POKER_AUDIO__` 诊断与试听接口兼容可用（能返回 `registeredSamples`、`loadedSamples`、`activeVoices` 并支持按 cue 名触发试听）。

---

# 四、技术防坑守卫（Do-Not-Break Guards）

1. **TypeScript 严格模式零妥协**：严格满足 `strict: true` 与 `noUncheckedIndexedAccess: true`，零 `any`、零无守卫 `as` 强转；保留 `src/paper/sound.ts` 对外导出契约，不破坏现有单测或引用方签名。
2. **零 404、零外链 CDN 与仓库体积守卫**：
   - `AUDIO_ASSET_MANIFEST` 与 `instrumentBank.ts` 中注册的**每一条路径都必须真实存在于 `packages/client/public/audio/`**，严禁注册不存在的文件；
   - **严禁运行时向任何外部 CDN（包括 `smplr` 默认的远程音源 CDN）发起音频请求**——`smplr` 必须仅以本地 `Sampler` + `import.meta.env.BASE_URL` 路径加载本地 `.ogg`，确保离线与 `VITE_BASE_PATH="./"` 构建下零外链、零 404；
   - **严禁把完整的 `VSCO-2-CE` / `VCSL` 仓库或未压缩 `.wav` 原文件留在工作区**，仅保留转码裁剪后的精选 `.ogg`（总大小 `≤ 2 MB`）。
3. **节点生命周期与 Autoplay 安全**：所有一次性 `AudioBufferSourceNode` / `GainNode` / `BiquadFilterNode` / `StereoPannerNode` 在 `onended` 时必须完整 `disconnect()`；`smplr` `Sampler` 需延迟至 `AudioContext` 存在后初始化，用户首次手势前绝不抛异常或刷控制台警告。
4. **响度均衡与防削波**：所有 `.ogg` 经过统一电平归一化并接入主输出 `DynamicsCompressorNode` + 软限幅器，确保连选、连发、技能+炸弹叠加绝不破音，且四级响度阶梯分明（高潮 > 技能 > 出牌 > 悬停）。
5. **更新 `packages/client/AUDIO_ASSETS.md`**：准确记录每个已入库 `sfx/` 与 `instruments/` `.ogg` 文件的 cue/乐器映射、上游来源仓库与原始文件路径（`VSCO-2-CE` / `VCSL` / Kenney / Freesound）、CC0 许可说明、时长与目标峰值（以及任何待补充热替换项的 ElevenLabs/Freesound 精确规格），清理文档中已过时的 BGM 循环说明。
