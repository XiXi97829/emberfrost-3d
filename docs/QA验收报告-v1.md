# 冰火人：熔光神庙 3D · 打磨后 QA 验收报告 v1

- 负责人：严过关（qa-lead）｜签收对象：8787 生产预览（`dist/` 13:08 重新构建 + `server/index.mjs` 新进程，收口时 `uptime` 209s）
- 环境：Windows / Chrome（Playwright 无头，ANGLE D3D11）/ 1440×900 · 1280×720 · 1024×768 · 800×600 / dpr 1 与 2
- 版本对应（为什么可以复用 12:27–12:47 的日志与 32 张 `qa-after-*`）：
  - 源码最后修改 `src/main.js` 12:09:14（`index.html` 11:41、`src/style.css` 11:53）→ 12:09 之后源码未变；
  - `dist/assets/` 13:08 重新构建，产物哈希 `index-BoImKoFI.js` / `index-zUi26sdP.css`，与本轮探针加载到的资源名 **完全一致**（`scripts/qa/logs/qa-boot.json` 的 `reqs`）→ 探针读到的就是当前 dist 的同一份字节；
  - 收口时只重跑了 `npm test`、`curl /health` 与 `qa-moon-png`（判据修订后重算 + 阳性对照），未重跑 3 分钟以上全套。
- 级别口径：**S1 阻断** / **S2 严重** / **S3 一般** / **S4 轻微（含观察项）**。本报告结论只取各探针 JSON 的 `summary` 计数，**不取退出码**（见 2.4）。

---

## 一、结论

**可交付（PASS with notes）：未发现 S1 / S2 缺陷；S3 未关闭 0 项（原 6 项全部关闭）；S4 新增观察 5 条（O-01…O-05）+ 口径/流程提示 2 条（O-06、O-07），均不阻塞交付；1 项残留风险（QA-01 冷启动耗时未达 2.5s 目标，列交付说明）。**

- QA-13 项基线缺陷中：**S2 ×2（QA-01、QA-02）、S3 ×6（QA-03…QA-08）、S4 ×5（QA-09…QA-13）** 的关闭状态见第三节；其中 QA-01 为「部分通过」、QA-02 降为 S4 性能观察、A-08 月盘按制作人裁决「通过（带备注）」、原 DOM 换算口径作废。
- 能玩、能通关、能联机：三关本地键盘通关（e2e-local 36/36）、联机建房→双端通关→下一章（e2e-online-play 13/13）、断线/刷新/离开确认/房主重开（qa-online 26/26）全部为**真实键盘/鼠标事件**路径，不是只调调试钩子。
- 签收口径修正 1 处：A-08 月盘尺寸以**独立截图 PNG 像素测量**为准（垂直亮径 17.1 / 21.0 / 22.9 / 17.6% 屏高），`qa-game` 里 DOM `scale` 换算的 12–14% 口径**作废**。

---

## 二、判据与结果

### 2.1 命令与实测对照（收口时复测项标记 ⟳）

| 命令 / 探针 | 结果 | 关键读数 |
| --- | --- | --- |
| `curl -s http://127.0.0.1:8787/health`（测试前） ⟳ | ✅ | `{"ok":true,"rooms":0,"players":0,"connections":0,"uptime":84}` |
| `npm test` ⟳ | ✅ **24/24 pass**，0 fail，2.08s，exit 0 | 模拟/物理/元素/存档/机关/出口/确定性快照/服务器房间生命周期（上轮 14 项 + 本轮新增 10 项；用例数只增不减） |
| `curl /health`（收口后） ⟳ | ✅ | `{"ok":true,"rooms":0,"players":0,"connections":0,"uptime":209}` |
| `e2e-local.mjs`（`scripts/qa/logs/e2e-local.log`） | ✅ `LOCAL E2E PASS` | 36 项 ok / 0 not ok；控制台错误 0 |
| `e2e-online.mjs`（`e2e-online.log`） | ✅ `ONLINE BASIC E2E PASS` | 24 项 ok / 0 not ok；含"房主收到队友离开提示""队友离开提示弹窗可见"；两页控制台错误 0 |
| `e2e-online-play.mjs`（`e2e-online-play.log`） | ✅ `ONLINE PLAYTHROUGH E2E PASS` | 13 项 ok / 0 not ok；真实键盘 + 权威服务器通关第一章并同步进第二章；控制台错误 0 |
| `qa-intro.mjs` | ✅ 5/5 | L1/L2/L3 字卡 1.45s / 0.94s / 1.43s（设计 1.5s）；R 重开不重播；错误 0 |
| `qa-layout.mjs` | ✅ 61/61 | 4 视口 × 15 项 + 控制台 0；细节见 3.7 |
| `qa-online.mjs` | ✅ 26/26 | 见 3.8 |
| `qa-game.mjs` | **62/65**（有效 62/62） | 3 条红（#8/#56/#59）均为已作废的 DOM 换算口径，见 O-06；音频/死亡/被困/过关/pill 全过 |
| `qa-boot.mjs` | **10/11** | 唯一红项：冷启动 ≤2500ms；进度连续性 4%→46%→78%→100% 通过 |
| `qa-perf.mjs` | **9/10** | 唯一红项：dpr2 p95 = 33.3ms（自设 ≤33ms，超 0.3ms） |
| `qa-moon-png.mjs` ⟳ | ✅ **8/8**（修订后判据：亮度 + 垂直直径；水平带含月环不作判据） | 见 2.2 |
| `qa-moon-png.mjs --baseline`（阳性对照） ⟳ | ✅ 按预期判红 **0/4** | 打磨前截图：菜单 盘心 15.9 vs 天空 83.9、垂直 5.0%；L1 21.1 vs 19.5、垂直 6.2% → 同一测量代码在"没有月亮"的图上必红 |

### 2.2 A-08 月盘：独立截图测量（阈值 95，簇见亮带高度占比）

| 场景 | 截图 | 盘心亮度 / 天空 | 垂直直径 | 结论（制作人意图 18–24%，容差 ±3 → 15–26%） | 水平（含星环投影，仅打印） |
| --- | --- | --- | --- | --- | --- |
| 菜单 | `qa-after-menu-1440.png` | 157.9 / 14.6 | **17.1%**（154px） | ✅ | 18.6% |
| L1 | `qa-after-game-1440.png` | 185.6 / 18.4 | **21.0%**（189px） | ✅ | 33.0%（月环+同屏亮物，不作判据） |
| L2 | `qa-after-l2-1440.png` | 186.4 / 42.7 | **22.9%**（206px） | ✅ | 31.4%（同上） |
| L3 | `qa-after-l3-1440.png` | 171.7 / 17.7 | **17.6%**（158px） | ✅ | 19.4% |

- 锚点：DOM 实测 `(1152, 212)`，即右上 1/3 区；`qa-moon-png` 实测盘面盒 x0 1067–1237 / y0 132–316，不与菜单 UI、标题、HUD 底带（y0 778）相交；`qa-game` #10/#25 的"不压 UI/不压 HUD"项通过。
- 制作人裁决记录：星环横向展开到 31–33% 属月环自然投影，A-08 硬验收（可见、右上、不压 UI/标题、亮度锚点）已满足，不据此打回。**口径修正后关闭**。

### 2.3 冷启动 / 性能读数（收口可引用）

**冷启动（全新 browser profile，`qa-boot.json`）**

| 运行 | FCP | `#boot.is-done` 加类 | `isDone`(探针观测) | 主线程空闲（可交互） | 阶段/进度是否连续 |
| --- | --- | --- | --- | --- | --- |
| cold | 148 ms | **4046 ms** | 4591 ms | 4618 ms | 4%→46%→78%→100%，4 段文案齐全 |
| cold2 | 144 ms | **4336 ms** | 4902 ms | 4924 ms | 同上 |
| shotRun（用于截图的那次导航） | 1660 ms | 4103→4125 ms | 4754 ms | — | 4%(359ms)→14% 载入引擎→46%(1774)→78%(2211)→100%(4103)，**1.8s 起每段持续可见** |
| 同页 reload | — | — | 718 / 665 ms | — | ✅ ≤1.2s |
| 进程热的新 context（warm2） | — | — | 3079 ms | — | ⚠️ 仍偏慢（基线 3384ms）；见 O-03 |

**帧率（无头环境，1440×900，游戏内静置 4s 采样）**

| 场景 | fps | p50 | p95 | max | >33.4ms 帧 | 画布 / 档位 |
| --- | --- | --- | --- | --- | --- | --- |
| dpr=1 | **60.3**（基线 53.4） | 16.7 | 17.0 | 17.5 | 0 | 1440×900 / pixelRatio 1 / lowTier=false |
| dpr=2 | **56.2**（基线 18.6） | 16.7 | **33.3** | 33.7 | 7 | 1440×900 / pixelRatio 1 / maxDpr 1.25 / lowTier=true（静态判据 `devicePixelRatio≥1.5`） |

**内存（renderer.info）**：首次 189 / 29 / 29 → 6×R + 4×往返后 189 / 29 / 29（geometries/textures/programs），无增长 ✅。

### 2.4 证据可信度自检（三种"假绿"）

| 风险 | 本轮处置 | 结论 |
| --- | --- | --- |
| **钩子绿**（测试调 API 而非玩家路径） | 布局/数值/时序类断言确实走调试接口读取内部状态（`__emberfrost` 等），不能单独作为"玩家能玩"的证据；**玩家真实路径**由 `e2e-local`（键盘 W/A/S/D/方向键/空格/Shift/Esc/R，36 项）、`e2e-online`（24 项，真实鼠标点击大厅/离开确认）、`e2e-online-play`（13 项，真实键盘 + 权威服务器联通）单独覆盖。本轮无法在真机用双手重现"手感"，见第四节。 | 可接受，边界已写明 |
| **空转守卫**（破坏后照样绿） | 做了一次**阳性对照**：`qa-moon-png.mjs --baseline` 用同一段像素测量代码去测打磨前截图（无月亮）→ **0/4 通过**，断言确实会红；另外 `qa-boot` 10/11、`qa-perf` 9/10、`qa-game` 62/65 三份日志里都**存在真实红条目**（阈值边界/口径），说明断言不是恒真。未对每支探针逐一做变异对照（时间预算），用"红条目真实存在 + 产物侧交叉测量"替代。 | 已做 1 次受控阳性对照 |
| **计数绿**（断言落在计数器/调用次数） | 关键判据落在**产物**上：A-08 落在截图 PNG 像素均值与直径（独立于运行时对象）；帧率落在 `requestAnimationFrame` 实际帧间隔；内存落在 `renderer.info`；提示条落在 `scrollWidth ≤ clientWidth`；焦点落在 `document.activeElement` + Tab 序列；房间清理落在服务端 `/health` 返回值。`posted.platformStop=1` 属事件计数，已用"事件被消费 + 按钮/提示产物"（获救 toast、chip、卡死前后 deaths 不变）交叉。 | 基本成立；`posted.*` 类计数单独看**不作强判据** |
| **退出码误读** | 本组探针**失败时退出码仍为 0**（阳性对照 0/4 通过时 `EXIT=0` 实测确认）。任何"看 exit code 全 0 就签"的做法都会误签；本报告所有结论均取自 JSON `summary` 的 pass/fail 计数。 | 已在流程里注明（O-07） |

---

## 三、按域签收表

> 依据 `docs/QA基线报告-v1.md` §4 的验收清单逐项签收。图例：✅ 通过 ／ ⚠️ 通过带备注/部分通过 ／ ❌ 未通过 ／ — 本轮未复测 ／ 未覆盖。

### 3.1 程序（全域守门，§4.1）

| 判据 | 实测 | 结论 | 证据 |
| --- | --- | --- | --- |
| `npm test` 全过、用例只增不减（上轮 14） | 24/24 pass，0 fail，2.08s | ✅ | 收口复跑 |
| 三套 E2E 全 PASS 且日志 0 error / 0 ASSERT FAILED | local 36 / online 24 / play 13 全 ok；三份日志控制台错误 0 | ✅ | `scripts/qa/logs/e2e-*.log` |
| 联机测试后 `/health` 归零 | 对局中 `rooms:1 players:2 connections:2`；房主刷新后 `rooms:0 players:0 connections:1`；收尾 `rooms:0 players:0 connections:0` | ✅ | `qa-online.json` healthPlaying/healthEnd；收口 `curl` |
| 首次加载仅同源 3 条请求、外部 0、失败 0 | `/` + `index-BoImKoFI.js` + `index-zUi26sdP.css`；`failed: []` | ✅ | `qa-boot.json` reqs/failed |
| build 无新增警告、dist 与 src 同步 | dist 13:08 晚于 src 12:09；探针加载哈希与 dist 产物一致 | ✅ | 文件时间戳 + `qa-boot.json` |
| 冷启动 ≤2.5s **或** 启动期有非静态进度反馈 | 进度反馈：4 阶段文案 + 进度条 4%→46%→78%→100% **连续可见**（shotRun 实测 0.36/0.37/1.77/2.21/4.10s）；`#boot.is-done` 前 `window.__emberfrost` 已就绪；耗时：置 done **4.05s** / 可交互 **4.62s**，未达 2.5s | ⚠️ **部分通过**（按"或"条件签收；耗时目标未达 → 残留风险 R1） | `qa-boot.json` cold/cold2/shotRun；`shots/qa-after-boot-progress-1440.png` |
| 热 reload ≤1.2s | 718 / 665 ms | ✅ | `qa-boot.json` cold.reloadMs / cold2.reloadMs |
| dpr=1 fps 不低于基线 53.4 | 60.3（p50 16.7 / p95 17 / max 17.5 / >33ms 0 帧） | ✅ | `qa-perf.json` dpr1 |
| dpr=2 fps ≥30（目标 50） | 56.2（p50 16.7 / max 33.7 / >50ms 0 帧） | ✅ | `qa-perf.json` dpr2 |
| dpr=2 p95 ≤33ms | **33.3ms**（超 0.3ms，7 帧 >33.4ms） | ⚠️ 观察项 O-01（非缺陷） | 同上 |
| 内存不高于首次进游戏 | 189/29/29 → 189/29/29 | ✅ | `qa-perf.json` memory |
| QA-03 离开房间按钮 | 联机中对局双方 `display:flex`（rect 1334,22–78×34）；鼠标点击弹「离开联机对局？」；Esc 取消回 playing；确认分支（回菜单 + 对端「队友离开了房间」）由 e2e-online 第 20–21 项与 qa-online peerGone 覆盖 | ✅ 关闭 | `qa-online.json` hostUi/leaveConfirm/peerGone；`qa-after-online-leave-confirm-1440.png`、`qa-after-online-host-1440.png` |
| QA-09 四弹窗 role/aria-modal/焦点/Tab | 大厅（focus `btn-create-room`）、暂停（`btn-resume`）、过关（`btn-next`）、离开确认/重来确认/通知（`btn-peer-ok`，Tab 圈定 cancel↔ok）；全部 `role=dialog aria-modal=true aria-labelledby`，`activeElement` 在弹窗内 | ✅ 关闭 | `qa-online.json` lobbyA11y/leaveConfirm；`qa-game.json` #29–31/#52 |
| QA-10 `platformEnd` 被消费 | `posted.platformStop=1`（`posted`: levelStart 1 / land 4 / ui 2 / death 2 / respawn 2 / padOn 1 / platformStop 1） | ✅ 音频侧关闭；特效侧未独立计数（见 3.4） | `qa-game.json` #42 |
| QA-12 `/health` 语义 | 现返回 `{ok,rooms,players,connections,uptime}`；`players` = 房内真人（0–2），`connections` = WS 连接数；实测 `rooms:1 players:2 connections:2`、`rooms:0 players:0 connections:1`；README 4.x 文字一致 | ✅ 关闭 | `qa-online.json`；README |

### 3.2 玩法（§4.2）

| 判据 | 实测 | 结论 | 证据 |
| --- | --- | --- | --- |
| 最大移速 5.2；长/短跳 1.63 / 0.96 | 本轮未重做逐帧输入采样 | — 未复测 | 逻辑层由 `npm test` 24 项守门；动态读数沿用基线 §2.2（本轮时间预算内未重跑） |
| 元素免疫/克制（火踩熔岩无伤、冰入熔岩死亡回安全点、酸液致命） | 冰女孩碰熔岩死亡 → 阵亡 chip + toast → 0.9s 内回安全点重生；`npm test` 元素免疫项通过 | ✅（单测 + 死亡实测） | `qa-game.json` death/deathShot |
| 输入隔离、暂停冻结 `time` 增量 0、暂停中按键不泄露、失焦自动暂停、过关界面 R/Esc 无反应 | 本轮未复测（探针未含） | — 未复测 | 沿用基线 §2.2 |
| `R` 重开清零 / 暂停中 R | 同上 | — 未复测 | 同上 |
| 三关数据未改、三关 bot 可通关 | 关卡几何/机关数据未做 diff 复核；bot 通关类用例在 `npm test` 24/24 内通过 | ⚠️ 仅单测层 | 收口 `npm test` |
| 评星：0 失误 3★、≤2 次 2★ | 2 次失误（冰 2）→ 2★，`aria-label="关卡评价：2 星（共 3 星）"`；L2 零失误 → 3★ | ✅ | `qa-game.json` #49/#57、win.winInfo |
| GD-05 结算分人失误 + 规则行 + 徽标 | `火 0 · 冰 2`；"0 失误 = 3★ · 1–2 次 = 2★ · 3 次及以上 = 1★"；徽标「用时新低」「失误新低」；「本机最佳用时 00:17 · 最少失误 2」 | ✅ | `qa-game.json` win；`qa-after-win-1440.png` |
| GD-02 被困/获救不改判定 | 沉底 `alive=true, y=-1.15, groundId=bridge-fire, deaths=0`；chip「火男孩 · 被困水底」；toast 两条；获救后 `y=0, deathsBefore/After [0,2] 不变`，toast「获救！」 | ✅ 关闭 | `qa-game.json` gd02；`qa-after-trapped-1440.png`、`qa-after-rescued-1440.png` |
| GD-08 联机房主重开 | 房主见重开按钮、队友隐藏；暂停按钮联机隐藏；点重开弹「重来本关？」（取消→`screen=playing,t=4.92` 未重置）；确认后两端同帧 `t=0.73`、出生点 `-3.5/3.5`、机关全复位、`rooms:1 players:2` 未解散 | ✅ 关闭 | `qa-online.json` restart 段；`qa-after-online-restart-confirm-1440.png` |
| QA-13 章节 pill 显示记录 | `最佳 00:17 · ★★☆` / `最佳 00:08 · ★★★` / `最佳 00:08 · ★★★`，与 `localStorage` 的 bestTime/bestDeaths 吻合 | ✅ 关闭 | `qa-game.json` #63 menuRecord；`qa-after-menu-record-1440.png` |
| GD-04 首进动作条 + 6s 淡回 hint；重开/回访不重播字卡 | L1 动作条 18 字 → 淡回短句 27 字 + 详解 41 字（578/578 未截断）；L2/L3 同构；intro 5/5，R 重开不重播 | ✅ | `qa-intro.json`；`qa-game.json` #12–15/#53–55 |

### 3.3 动画（§4.3）

| 判据 | 实测 | 结论 | 证据 |
| --- | --- | --- | --- |
| QA-08 死亡过渡：`death` 后角色可见且快速塌陷 | 可见 **283ms**（设计 0.16s），`scale.y` 轨迹 0.95→0.86→…→**0.55**（设计 0.55）；三帧截图：0.3s 帧角色已消散、由 toast「冰女孩碰到了熔岩！」+ 底部阵亡 chip 承接 → 0.6s 帧已带护盾出现 → 0.9s 帧恢复站立 | ✅（时长口径） | `qa-game.json` #34–35 death；`qa-after-death-0.3s/0.6s/0.9s-1440.png`、`qa-after-death-toast-1440.png` |
| QA-08 复活：`root.visible` 恒 true | 复活后 10 帧 `invisibleAfterRespawn=0`；`scale.y` 0.58→0.66→0.71→0.76→1.0→**1.07**→0.97→0.99（设计 0.55→≥1.05→1.0） | ✅ 关闭（22Hz 隐身闪烁已消失） | `qa-game.json` #36–37 |
| — 帧数口径 | 基线清单写"可见 ≥8 帧"，无头环境帧间隔 ~47ms，实测 **6 帧 / 283ms** | ⚠️ 记 O-04：判据改回墙钟时长（≥0.16s），帧数表述作废 | 同上 |
| 降档档位为静态判据（不得按 runtime fps 重算） | dpr=1 `lowTier=false`、dpr=2 `lowTier=true`（`devicePixelRatio=2`）；dpr=2 `maxDpr=1.25`、首帧 `pixelRatio=1` 从 1.0 起步（A-11） | ✅ | `qa-perf.json` early |
| 起跳延迟 ≤50ms、落地分级、桥/升降台载人同步、两级可见性守卫、镜头回稳 | 未复测 / 未独立核验 | — 未复测 | — |

### 3.4 特效（§4.4）

| 判据 | 实测 | 结论 | 证据 |
| --- | --- | --- | --- |
| dpr=1 帧率不低于基线（3 pass 全开） | 60.3 vs 53.4 | ✅ | `qa-perf.json` |
| 死亡闪屏与 toast 同帧 | `deathShot.times`：`audio=26ms, toast=26ms`（同一采样帧） | ✅ | `qa-game.json` deathShot |
| A-02 酸液面亮度（P95 ≤58% 则无需 VFX-03 后备） | 液面区 P95 = **104 / 255 = 40.8%**（over58 像素 0.39%）；基线同区 P95 194（17.31%） | ✅ | `qa-game.json` acid |
| 过关庆祝 VFX-01（0.35s 礼花、余韵约束、主爆计数） | 已落盘 `qa-after-win-celebrate-1440.png`，但未做粒子计数断言、未目视核数 | 未覆盖（读数项） | — |
| `platformEnd`（VFX-04 尘环 12+4 粒、0.035 震屏） | 事件已被消费（音频侧 `platformStop=1`）；粒子数与震屏幅度未独立计数 | 未覆盖（读数项） | `qa-game.json` #42 |
| `padOff` 负向（无人时不得预警）、L3 松手后 3Hz 脉动 | 未测 | 未覆盖 | — |
| 宝石/解锁/符文 20 次连触粒子池回落 | 未复测 | — 未复测 | — |

### 3.5 音频（§4.5）

| 判据 | 实测 | 结论 | 证据 |
| --- | --- | --- | --- |
| 首次手势后 `ctx.state==='running'`、`musicStarted===true` | `running / true`，`phrases=6` | ✅ | `qa-game.json` audio.afterGesture |
| `stats()` 字段齐全 | 21 个字段（含 `sampleRate/musicStartedAt`），无缺项 | ✅ | `qa-game.json` #20 |
| 暂停闷化 `musicGainDb ≤ −4` | **−7.5 dB**；Esc 恢复后回到 0 dB | ✅ | `qa-game.json` #32–33 |
| 死亡后让位 ≤−4 dB 且随后回 0 | 死亡后 200ms **−5.2 dB** → 恢复 **0 dB**；`posted.death=2`（duck 生效） | ✅ | `qa-game.json` #40–41 |
| `platformEnd → platformStop` 一对一（QA-10） | `posted.platformStop=1`、`padOn=1` | ✅（音频侧） | `qa-game.json` #42 |
| `meter()` 读数 | 对局内 `peakDb=-23.3 / rmsDb=-30.0`（实时读数，非离线削波测量） | 观察（无削波迹象；不作为电平层级逐项对照） | `qa-game.json` #22 |
| 节点泄漏（连跳 30 次 `created−released ≤24`）、静音后刷新 `musicStarted=false`、静音 M 键持久化、§6 电平层级逐项、§10 表 13 条/人工走查 2·3·5·6·8 听感 | 未复测 / 未人工 | 未覆盖 / 未人工验证 | — |

### 3.6 美术 / 渲染可读性（§4.6）

| 判据 | 实测 | 结论 | 证据 |
| --- | --- | --- | --- |
| QA-05 `.menu-foot` 可读 | 12px、`rgba(232,222,232,0.66)`（基线 11px / alpha 0.42）；目视整句可读 | ✅ 关闭 | `qa-game.json` #11；`qa-after-menu-1440.png` |
| QA-05 `.side-caption` 不被场景亮部切过 | 章名区在独立暗底面板（rect 1216.5,392.5–1368,507.5）；目视"01 / 余烬前庭 / EMBERFROST TEMPLE"不再压亮地砖与门柱 | ✅ 关闭 | `qa-after-menu-1440.png` vs `qa-baseline-menu-1440.png` |
| QA-06 关键信息字号 ≥12px | `.hud-mode 12px`、`.hud-chapter 12px`、`#hud-timer 15px`、`.gem-count b 18px` → 4 项达标；键位类 `.gem-label/.control-head em/.keycap/.keys-note` = **11.5px**（低于目标 0.5px） | ⚠️ 主体关闭，余 0.5px 观察 O-02 | `qa-game.json` #18–19 fonts/subFonts |
| A-01 两主角入画、不压 UI | 481 机位包络：火 {773,569–985,764}、冰 {920,557–1130,780}，与菜单 UI 重叠 0；距 `.role-cards` 右缘 41px；当前帧 917 < 961；目视菜单两位主角同框 | ✅ 关闭 | `qa-game.json` #0–7；`qa-after-menu-1440.png` vs 基线（基线仅冰女孩） |
| A-08 月亮 | 垂直亮径 17.1/21.0/22.9/17.6%（15–26% 内）；盘心亮度 157.9/185.6/186.4/171.7 vs 天空 14.6/18.4/42.7/17.7；锚点 (1152,212)；不压 UI/标题/HUD | ✅ 关闭（口径修正，制作人裁决"通过带备注"） | 2.2 表；`qa-moon-png.json`；阳性对照 `qa-moon-png.baseline.json` |
| 三章主题一致性（紫夜/深蓝/酒红） | L1 目视（紫夜+暖月光）、L2 目视（青蓝主题+更大月盘）；L3 仅探针读数（`qa-after-l3-1440.png` 未逐条目视） | ⚠️ 部分目视 | `qa-after-l1/l2/l3-1440.png` |
| 零外部资源 | 3 条同源请求，无图片/字体/音频文件请求 | ✅ | `qa-boot.json` |

### 3.7 UI / 文案（§4.7）

| 判据 | 实测 | 结论 | 证据 |
| --- | --- | --- | --- |
| QA-04 窄窗键位映射可见 | 1024/800：`compact-keys` 显示、双卡隐藏（`qa-after-game-800.png` 目视底栏一行"火 WASD · 空格 / 冰 方向键 · 右Shift"）；1440/1280：双卡显示、紧凑行隐藏 | ✅ 关闭 | `qa-layout.json`；`qa-after-game-800/1024.png` |
| QA-07 800×600 大厅底部不被裁 | `.lobby-foot` bottom：800 → **524.0 ≤ 600**；1024 → 672.1 ≤ 768；1280 → 648.1 ≤ 720；1440 → 738.1 ≤ 900；面板 `scrollH == clientH`（472/472、612/612） | ✅ 关闭 | `qa-layout.json`；`qa-after-lobby-800.png` 目视"联机服务已连接"整行在视口内 |
| 四视口布局审计（无裁剪/无滚动/无重叠/提示不截断） | 61/61：clipped 全空、HUD 冲突 0、提示条 1 行且 `scrollW ≤ clientW`（578/578、758/758） | ✅ | `qa-layout.json` |
| 800×600 菜单（hero/脚注/胶囊） | clipped 0、无页面滚动 | ✅ | `qa-layout.json`；`qa-after-menu-800.png`（未目视） |
| 所有按钮/输入框有可读名称（unnamed=0） | 本轮未重做审计 | 未覆盖 | — |
| 错误文案齐全（房间不存在 / 4 位房间码 / 无法连接 / 小写转大写） | 本轮未复测 | — 未复测 | 沿用基线 |
| 提示条三关 ≤2 行不截断 | L1/L2/L3 实宽 578/578，L2 详解 37px 高；动作条/短句/详解三段齐全 | ✅ | `qa-game.json` #15/#54–55 |
| 无占位符 / 无 `----` / 无错别字 | 未做全量字符扫描；本轮目视的 12 张 `qa-after-*` 中未见占位符或 `----` | ⚠️ 抽检通过 | — |
| 联机身份标注 | 房主「联机 YW93 · 你是火男孩」/ 队友「联机 YW93 · 你是冰女孩」；只显示本人键位卡（联机态目视：顶栏有"离开房间"、"冰女孩 · 待机"chip、仅左侧一张火男孩卡） | ✅ | `qa-online.json`；`qa-after-online-host-1440.png`、`qa-after-online-guest-1440.png` |

### 3.8 联机专项（`qa-online.json` 26/26）

| 项 | 实测 | 结论 |
| --- | --- | --- |
| 建房/房间码 | 生成 `YW93`；`/health` 建房后 `rooms:1 players:1` → 入房后 `rooms:1 players:2 connections:2` | ✅ |
| 双方 UI | 「离开房间」双方 `flex` 可见；暂停按钮联机隐藏；只显示本人键位卡；HUD 身份正确 | ✅ |
| 离开确认（鼠标） | 标题「离开联机对局？」，按钮「继续游戏留在当前关卡」/「离开房间返回主菜单」；焦点 `btn-peer-ok`、Tab cancel↔ok 圈定=true；Esc 取消回 `playing`；目视焦点环落在「继续游戏」（安全默认） | ✅ |
| 重开确认 | 标题「重来本关？」，焦点 `btn-peer-ok`，Tab 圈定；Esc 取消未重置（t=4.92）；确认后两端 t=0.73 | ✅ |
| 房主刷新 | 队友收到「房主离开了房间」（`role=dialog`、焦点在弹窗内）；房主侧 `rooms:0 players:0` | ✅ |
| 队友硬断线（`ws.close()`） | 房主 **49ms** 内收到「队友离开了房间」；收尾 `rooms:0 players:0 connections:1` | ✅ |
| 控制台错误 | 0 | ✅ |

### 3.9 逐项关闭状态（对基线 QA-01 … QA-13）

| ID | 原级别 | 关闭状态 | 依据 |
| --- | --- | --- | --- |
| QA-01 冷启动 | S2 → 残留风险 | **⚠️ 部分通过**（进度反馈达标、耗时未达）——不计未关闭缺陷，列 R1 | 2.3 表；制作人裁决 3 |
| QA-02 HiDPI 性能 | S2 → S4 观察 | **✅ 关闭**（dpr2 18.6 → 56.2fps；p95 33.3 记 O-01，不作缺陷） | `qa-perf.json` |
| QA-03 联机无鼠标退出入口 | S3 | **✅ 关闭** | 3.1/3.8 |
| QA-04 ≤1180 键位卡消失 | S3 | **✅ 关闭**（紧凑键位行） | 3.7 |
| QA-05 菜单脚注/章名对比度 | S3 | **✅ 关闭** | 3.6 |
| QA-06 HUD 小字 | S3 | **✅ 关闭**（4 项关键信息 ≥12px；键位小字 11.5 记 O-02） | 3.6 |
| QA-07 800×600 大厅裁切 | S3 | **✅ 关闭**（bottom 605.2 → 524） | 3.7 |
| QA-08 死亡瞬没/22Hz 闪烁 | S3 | **✅ 关闭**（时长口径；O-04 记帧数口径） | 3.3 |
| QA-09 弹窗 a11y | S4 | **✅ 关闭**（4 类弹窗 role/aria-modal/焦点/Tab） | 3.1 |
| QA-10 `platformEnd` 死事件 | S4 | **✅ 关闭**（音频侧 `platformStop=1`；特效侧读数未覆盖） | 3.1/3.4 |
| QA-11 基线资产过期 | S4（流程） | **✅ 关闭**（`qa-after-*` 32 张对本轮构建重拍；对比图均同分辨率同机位） | 第五节 |
| QA-12 `/health` 字段语义 | S4 | **✅ 关闭**（`players` 改为房内真人、新增 `connections`；README 同步） | 3.1 |
| QA-13 最佳纪录无处可看 | S4 | **✅ 关闭**（章节 pill 显示"最佳 00:17 · ★★☆"） | 3.2 |

---

## 四、缺陷 / 观察项清单

### 4.1 未关闭缺陷

| ID | 级别 | 现象 | 复现步骤 | 建议 |
| --- | --- | --- | --- | --- |
| — | — | **无未关闭的 S1 / S2 / S3 缺陷** | — | — |

### 4.2 新发现 / 观察项（均 S4 及以下，不阻塞交付）

| ID | 级别 | 现象 / 读数 | 复现步骤或证据 | 建议 / 处置 |
| --- | --- | --- | --- | --- |
| O-01 | S4 性能观察 | dpr=2 游戏内 **p95 = 33.3ms**，比自设判据 ≤33ms 超 0.3ms（7 帧 >33.4ms，`max=33.7`，`>50ms` 0 帧）；fps 56.2 已满足验收 ≥30 与目标 ≥50 | `node scripts/qa/qa-perf.mjs` → `qa-perf.json` dpr2.fps | 制作人已裁决：通过，仅记录；若真机复测 p95 持续 >33ms 再排期 |
| O-02 | S4 可读性 | 键位类小字 4 项 11.5px（`.gem-label` / `.control-head em` / `.keycap` / `.keys-note`），距 12px 目标差 0.5px（基线为 10–10.5px，已提升） | `qa-game.json` fonts/subFonts | 可延后；改 CSS 字号时注意 800 宽下 HUD 不重叠（复跑 `qa-layout`） |
| O-03 | S4 启动 | 进程热的新 context 首帧 **3079ms**（基线 3384ms）；同页 reload 718/665ms 达标 | `qa-boot.json` warm2/cold.reloadMs | 与 QA-01 同源（模块执行期主线程占用）；真机复测时一并看 |
| O-04 | S4 口径 | QA-08 死亡塌陷可见 **283ms**（≥0.16s 达标），但仅 **6 帧**（无头环境帧间隔 ~47ms），未达基线清单"≥8 帧"的帧数写法 | `qa-game.json` death（visDeadFrames 6 / visDurMs 283） | 判据改为墙钟时长；帧数表述作废 |
| O-05 | S4 读数 | 过关面板延迟 **882ms**（设计 0.95s，早约 68ms≈4 帧；±0.3s 容差内）；基线同项 962–1251ms | `qa-game.json` win.modalDelay | 不判缺陷；若后续要求严格 0.95s 再调 |
| O-06 | 口径修正（已关闭） | A-08 月盘原 `qa-game` 用 DOM `scale` 换算得 12.4/13.4/14.0%，与截图实测 17.1–22.9% 不符；水平带含星环/同屏亮物被污染 | `qa-game.json` #8/#56/#59 作废；`qa-moon-png.json` 8/8；阳性对照 0/4 | 关闭；月盘以 PNG 像素法（亮度+垂直直径）为唯一判据 |
| O-07 | 流程提示 | 本组探针**失败时退出码仍为 0**（`qa-moon-png --baseline` 0/4 通过时 `EXIT=0` 实测） | `node scripts/qa/qa-moon-png.mjs --baseline; echo EXIT=$?` | 签收一律读 `summary.total/pass/fail`；如要接入 CI，须给 `tracker` 加非零退出码 |

### 4.3 残留风险（须写入交付说明）

| # | 风险 | 现状 | 说明 |
| --- | --- | --- | --- |
| R1 | **QA-01 冷启动未达 2.5s** | 置 done 4.05s / 可交互 4.62s（3 次冷启动 4046/4336/4125ms 置类，isDone 4591/4902/4754ms）；热 context 3079ms | 进度条 + 4 阶段文案连续可见、`is-done` 前 API 就绪，"或"条件达标；**耗时目标未达、真机待复测**。本机为无头 ANGLE，真机 GPU/着色器缓存命中后应更快，未验证 |
| R2 | dpr=2 p95 边界 | 33.3ms（O-01） | 仅 7 帧超 33.4ms，无 >50ms 帧；真机长跑未测 |
| R3 | 听感/外设/跨浏览器 | 音频 14 条听感、手柄、Firefox/Safari、真机 GPU 长时稳定性、公网延迟/丢包 —— **均未人工/未实机验证** | 制作人已确认按此口径交付 |
| R4 | 本轮未复测的动态项 | 输入时序采样（按键→位移延迟、松开→停止、长/短跳峰值）、暂停冻结、R 重开清零、失焦自动暂停、静音持久化、按钮 unnamed、错误文案、粒子池/节点泄漏/削波 | 时间预算内只复跑关键短检查；这些项沿用基线 §2.2 读数或仅单测层覆盖 |

---

## 五、before → after 对比图清单（18 对，同分辨率同机位）

> 路径：`shots/qa-baseline-<name>.png`（11:17–11:21 打磨前）→ `shots/qa-after-<name>.png`（12:33–12:47 打磨后）。「目视」列 ✓ = 本轮逐张看过原图；— = 只核对了程序读数。
> 另 14 张 `qa-after-*` 为新增机位（非配对）：`boot-progress-1440`、`death-0.3s/0.6s/0.9s-1440`、`game-intro-1440`、`guide-800`、`l2-guide-1440`、`l3-1440`、`l3-guide-1440`、`menu-record-1440`、`online-leave-confirm-1440`、`online-restart-confirm-1440`、`rescued-1440`、`trapped-1440`、`win-celebrate-1440`（共 18+14=32，与 `shots/qa-after-*.png` 数量一致）。

| # | 机位 | 目视 | 看到了什么（before → after） |
| --- | --- | --- | --- |
| 1 | `menu-1440` | ✓ | 前：只看到冰女孩站在右侧、无月亮，脚注 11px alpha .42 压在浅色地砖上几乎不可读，右下"01 余烬前庭"叠在发光水晶/门柱上。后：**火男孩与冰女孩同框**（火左冰右）、**右上出现带环月盘**、右下章名进独立暗底块不再被亮部切过、脚注 12px/alpha .66 整句可读；三张 pill 多出"最佳 00:17 · ★★☆"记录条 |
| 2 | `menu-800` | — | 读数：clipped 0、无滚动、三 pill 可见、脚注在 800 下按断点隐藏（probe 未报裁剪） |
| 3 | `game-1440` | ✓ | 前：顶栏小字、底部只有长提示。后：顶栏字号加大（身份/章名 12px、计时 15px、宝石 18px），底部左右两张键位卡 + 中间提示条 + 右上月盘，HUD 三块零重叠、提示 1 行未截断 |
| 4 | `game-1280` | — | 读数：双键位卡显示、紧凑行隐藏、提示 578/578、HUD 冲突 0、月盘不压底带 |
| 5 | `game-1024` | — | 读数：双卡隐藏、`compact-keys` 显示；提示 758/758 未截断；clipped 0 |
| 6 | `game-800` | ✓ | 前：**没有任何键位提示**（双卡整块消失）、提示条三行长句。后：底部提示条下多出紧凑键位行"火 WASD · 空格 / 冰 方向键 · 右Shift"，三段提示未截断，HUD 冲突 0 |
| 7 | `game-intro-1440` | — | 读数：字卡左上 (72,104)、"第一章 · 余烬前庭"、同帧动作条"冰女孩 → 踩橙色圆盘，给火男孩升桥"（GD-04） |
| 8 | `l2-1440` | ✓ | 前：长提示 + 无月盘/暗背景。后：青蓝主题章节、月盘更大（22.9%）、露台/升降台/青桥结构、底部双卡 + 提示两行（短句粗体 + 详解） |
| 9 | `win-1440` | ✓ | 前：过关面板（2 星）。后：面板居中（560 宽、scrollH=clientH 553），标题「关卡完成」、★★☆、`00:17`、`火 0 · 冰 2`、两枚徽标「用时新低」「失误新低」、「本机最佳用时 00:17 · 最少失误 2」、评星规则行、主按钮「下一章 · 熔流工坊」带焦点环、次按钮「返回主菜单」；背景仍可见月盘 |
| 10 | `win-800` | — | 读数：面板 560×512 居中、无内部滚动、clipped 0 |
| 11 | `win-l3-1440` | — | 读数：标题「全部通关」、按钮「从头再战 · 第一章 · 余烬前庭」（#60–61）；未目视 |
| 12 | `pause-1440` | — | 读数：暂停弹窗 `role=dialog`、焦点 `btn-resume`、Tab 在 3 按钮内圈定、音乐 −7.5dB；未目视 |
| 13 | `death-toast-1440` | ✓（以 0.3/0.6/0.9s 三帧对照） | 前：失误当帧冰女孩**整帧消失**，只剩火男孩 + 顶部 toast，场景里没有任何过渡痕迹。后：toast 同帧出现（26ms/26ms）、底部出现阵亡 chip，随后 0.6s 帧可见冰女孩带护盾弹入（scale 1.07 过冲），0.9s 恢复站立；全程 `root.visible` 复活后恒 true |
| 14 | `online-host-1440` | ✓ | 前：顶栏只有音量键，**没有退出入口**；单卡；长提示。后：顶栏右侧露出「离开房间」按钮、HUD 标「联机 YW93 · 你是火男孩」+ ping chip，只保留左侧火男孩卡，底部状态 chip「冰女孩 · 待机」 |
| 15 | `online-guest-1440` | — | 读数：队友只显示冰女孩卡（`host:[true,false] / guest:[false,true]`）、HUD 身份"你是冰女孩"；未目视 |
| 16 | `online-hostleft-1440` | — | 读数：房主刷新后队友收到「房主离开了房间」`role=dialog`、焦点在弹窗内、文案"房主已经解散了房间…"；未目视 |
| 17 | `online-peer-disconnected-1440` | ✓ | 队友断线后房主侧弹窗「队友离开了房间」+ 说明"联机合作需要两个人。房间已解散…" + 主按钮「返回主菜单」+ 右上 `×`；49ms 内弹出 |
| 18 | `lobby-800` | ✓ | 前：底部"联机服务已连接 · 60Hz 模拟/30Hz 快照"被裁出视口（foot bottom 605.2）。后：面板整体收紧（472 高），底部连接状态整行可见（bottom 524 ≤ 600），房间码 `56BU`、等待队友加入按钮、右上关闭键全在视口内；背景菜单可见但被遮罩压暗 |

---

## 六、未覆盖范围与未验证项

| 类别 | 具体 | 为什么没覆盖 |
| --- | --- | --- |
| 人工听感 | 音频 §10 表 13 条中第 2/3/5/6/8 条、响度平衡、UI 音与 BGM 是否互相压住 | 无监听环境；QA 只签"是否走查"，不判听感 |
| 硬件/外设 | 手柄（Gamepad）映射与振动 | 无手柄实机；仅代码层存在 `_readPad` |
| 真机 GPU | 真实显示器刷新率下的帧率/长时稳定性、冷启动耗时与着色器缓存效果、dpr=2 p95 | 本报告帧率与启动耗时全部来自无头 Chrome（ANGLE D3D11）；R1/R2 需真机复测 |
| 跨浏览器 | Firefox / Safari、真实浏览器缩放（Ctrl +/−）、移动端/触屏、≤640px 断点 | 本轮只用 Chromium 四视口 |
| 网络 | 公网/跨机延迟、丢包、抖动下的联机手感与房间稳定性 | 只测 localhost（RTT 2–13ms、ping chip 实测）与 `ws.close()` 硬断线 |
| 服务端压力 | 异常输入洪泛、多房并发、长时内存 | 未压测；`sanitizeInput` 白名单只读代码 |
| 本轮未复测的动态项 | 逐帧输入采样（按键→位移、松开→停止、长/短跳峰值、三套冰女孩跳跃键）、暂停 `time` 增量、R 重开清零、失焦自动暂停、过关界面 R/Esc 无反应、静音持久化与 `aria-label` 切换、错误文案与 unnamed 审计、粒子池/音频节点泄漏、过关庆祝粒子计数与余韵、VFX-04 尘环/震屏计数、`padOff` 负向、L3 圣台脉动 | 上轮中断后限时收口；未重跑 3 分钟以上全套。其中逻辑层由 `npm test` 24 项守门，呈现层读数沿用基线或标"未覆盖" |
| 截图目视 | 18 对中 9 对逐张目视；其余 9 对只核对了探针读数；14 张新增机位中目视 8 张（boot-progress、death 0.3s/0.6s/0.9s、trapped、online-leave-confirm、online-restart-confirm、menu-record） | 时间预算；读数与目视结论一致，但"观感是否好看"不归 QA 判 |
| 其它 | 未做源码 diff 复核（三关几何/机关数据是否被改）、未做 git 历史核对 | 无 git 基线可比；以 `npm test` 三关 bot 与探针流程通过作间接证据 |

---

## 七、可复跑探针 / 日志 / 截图路径

```
scripts/qa/qa-intro.mjs       → scripts/qa/logs/qa-intro.json        5/5
scripts/qa/qa-layout.mjs      → scripts/qa/logs/qa-layout.json       61/61
scripts/qa/qa-online.mjs      → scripts/qa/logs/qa-online.json       26/26
scripts/qa/qa-game.mjs        → scripts/qa/logs/qa-game.json (+qa-game.run.log)  62/65（有效 62/62）
scripts/qa/qa-boot.mjs        → scripts/qa/logs/qa-boot.json         10/11
scripts/qa/qa-perf.mjs        → scripts/qa/logs/qa-perf.json         9/10
scripts/qa/qa-moon-png.mjs    → scripts/qa/logs/qa-moon-png.json     8/8（本次收口重跑）
  └ --baseline 阳性对照       → scripts/qa/logs/qa-moon-png.baseline.json   0/4（预期红）
scripts/qa/logs/e2e-local.log / e2e-online.log / e2e-online-play.log  全部 PASS
shots/qa-after-*.png（32 张） / shots/qa-baseline-*.png（18 张）
```

- 前置：`npm test`（24/24）、`BASE_URL=http://127.0.0.1:8787/ node scripts/e2e-*.mjs`、`curl -s http://127.0.0.1:8787/health`。
- 探针只读、不改源码；`qa-moon-png.mjs` 本轮只加了 `--baseline` 参数分支（阳性对照用），默认行为与判据不变。
- **签收提醒**：这些脚本失败时退出码仍为 0，看 `summary.pass/fail`，别看 `$?`。

---

### 附：一句话结论

**进度反馈、联机退出入口、窄窗键位、弹窗可访问性、死亡过渡、月盘与纪录回看都已实测收口，0 项 S1/S2/S3 未关闭；唯一没有打到目标的是冷启动耗时（4.05s vs 2.5s），按"或"条件签收但必须写进交付说明——验收通过带备注，S4 观察 5 条（另 2 条口径/流程提示），残留风险 4 组。**
