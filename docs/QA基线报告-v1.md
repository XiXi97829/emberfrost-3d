# 冰火人：熔光神庙 3D · 打磨前 QA 基线报告 v1

- 负责人：严过关（qa-lead）｜基线对象：8787 生产预览（`dist/` + `server/index.mjs`，uptime≈2100s，构建 11:02）｜环境：Windows / Chrome（Playwright 无头，ANGLE AMD Radeon D3D11）/ 1440×900·1280×720·1024×768·800×600 / dpr 1 与 2。
- 本轮只做只读探测，未改任何源码；证据截图见第 2.4 节。
- 级别口径：**S1 阻断**（进不去/卡死/存档损坏/主玩法不可用）、**S2 严重**（核心功能错或核心体验指标劣化且绕过代价高）、**S3 一般**（体验受损但可玩）、**S4 轻微**（文案/间距/不影响理解的瑕疵）。另标【打磨项】= 不算 bug 但值得本轮处理，【待确认】= 证据不足需真机复测。

---

## 1. 结论摘要

1. **当前版本可以作为打磨基线**：功能面完整、`npm test` 14/14、三套 E2E 全 PASS、0 控制台错误、0 外部请求、房间清理正常，**未发现 S1 阻断缺陷**。
2. **最需要先修（按优先级）**：
   - **QA-01 首屏冷启动**：冷启动（新浏览器 profile）到首帧 **6.3s**（FCP 5.9s），期间只有静态「正在点亮神庙…」，无进度反馈 —— 直接砸"首屏第一印象"。
   - **QA-02 HiDPI 渲染负担**：dpr=2 时画布 2304×1440（3.32M px，pixelRatio 上限 1.6 + 3 个 composer pass），同机实测 **18.6fps**（p50 50ms，56 帧里 54 帧 >33ms），dpr=1 为 53.4fps；冷启动 9.2s。（待真机确认绝对帧率，相对劣化 2.9× 已实测）
   - **QA-03 联机无鼠标退出入口**：`#btn-leave-room`（"离开房间"）带 `is-hidden` 且 JS 永不移除，实测联机对局中 `display:none`；纯鼠标玩家只能靠 `Esc`，否则只能刷新页面（刷新会让对端收到"房主已离开/房间解散"）。
3. **次要但会立刻被玩家遇到**：≤1180px 宽（1024×768、800×600、半屏窗）游戏内键位提示卡整块消失（QA-04）；菜单脚注 11px / alpha 0.42 叠在浅色地砖上几乎不可读、右下章名与 3D 亮部重叠（QA-05）；HUD 承载关键身份信息的 `.hud-mode` 只有 10.5px（QA-06）；800×600 大厅底部"联机服务已连接"被裁出视口（QA-07）。
4. **手感参数实测全部按规格成立**（不是"假完成"）：可变跳跃高度 长按 1.63 / 短按 0.96（理论 9.6²/(2×27)=1.707）；暂停冻结模拟且按键不泄露；R/Esc/P/M/1-3/小键盘 0·Enter 全部生效；联机只显示本人键位卡、双向同步、硬断线 127ms 内对端收到提示、房间归零。
5. 无 S1；S2×2、S3×6、S4×5，详见第 3 节。P2 级纯观感项目未展开，只记录。

---

## 2. 基线与回归结果

### 2.1 执行的命令与结果

| 命令 | 结果 | 关键输出 |
| --- | --- | --- |
| `npm test` | ✅ 14/14 pass，0 fail，1.89s | 物理/跳跃上限、元素免疫、存档复活、酸液河不可强跳、机关桥升降、出口解锁、过关冻结、快照确定性+插值、服务器房间生命周期 |
| `BASE_URL=http://127.0.0.1:8787/ node scripts/e2e-local.mjs` | ✅ `LOCAL E2E PASS`，exit 0 | 控制台错误 0 条；三关可进/结算/下一章/回菜单 |
| `BASE_URL=http://127.0.0.1:8787/ node scripts/e2e-online.mjs` | ✅ `ONLINE BASIC E2E PASS`，exit 0 | 房间已清理 `rooms=0`；两页面控制台错误 0 条 |
| `BASE_URL=http://127.0.0.1:8787/ node scripts/e2e-online-play.mjs` | ✅ `ONLINE PLAYTHROUGH E2E PASS`，exit 0 | 真实键盘事件 + 权威服务器通关第一章；下一章两端同步；房间解散提示；0 错误 |
| `curl /health`（各阶段前后） | ✅ | 测试前 `rooms=0`；建房后 `rooms=1`；每轮结束后 `rooms=0` |
| 自写只读探针 A（1440×900 全流程） | ✅ 完成，0 异常 | 见 2.2 |
| 自写只读探针 B（800×600） | ✅ 完成，0 异常 | 见 2.2 / QA-07 |
| 自写只读探针 C（1280×720 / 1024×768） | ✅ 完成，0 异常 | 见 2.2 |
| 自写只读探针 D（联机双上下文） | ✅ 完成，0 异常 | 见 2.2 |
| 自写只读探针 E（冷/热启动 + dpr=2） | ✅ 完成 | 见 2.2 / QA-01、QA-02 |

> 探针脚本放在系统临时目录（`%TEMP%/qa-emberfrost/*.mjs`），**不在仓库内**，不改源码。运行 e2e 时覆盖了同名 `shots/e2e-*.png`（已是当前版本的重拍，见 QA-11）。

### 2.2 实测数值基线（打磨后用同法复测对比）

**启动 / 资源**

| 项 | 实测 | 备注 |
| --- | --- | --- |
| 冷启动（全新浏览器 profile）→ `#boot.is-done` | **6338 ms**（FCP 5904 ms；load 1142 ms） | 主线程在 module 执行期被渲染器初始化/着色器编译占住 ~4.7s |
| 同页 reload → 首帧 | 941 ms（FCP 636 ms） | |
| 同浏览器第二个 context（进程热）→ 首帧 | 3384 ms（FCP 372 ms） | 首屏文字先出，随后 ~3s 才进第一帧 |
| dpr=2（1440×900 CSS）→ 首帧 | 9172 ms | 画布 2304×1440 = 3.32 M px |
| 首次加载网络请求 | 3 条（`/`、css、js），**外部请求 0**，失败 0 | 零外部资源声明成立 |

**帧率（本次无头环境：AMD 独显/iGPU ANGLE D3D11，1440×900，游戏内静置 4s 采样）**

| 场景 | fps | p50 | p95 | max | >33.4ms 帧 | >50ms 帧 |
| --- | --- | --- | --- | --- | --- | --- |
| dpr=1 游戏内 idle | 53.4 | 16.7 | 33.3 | 116.7 | 7 | 4 |
| dpr=2 游戏内 idle | 18.6 | 50.0 | 67.0 | 83.2 | 54（共 56 帧） | — |

**内存/泄漏（renderer.info）**

| 时点 | geometries | textures | programs | JS heap |
| --- | --- | --- | --- | --- |
| 首次进游戏 | 180 | 29 | 26 | 29 MB |
| 6 次 `R` 重开 | 177 | 29 | 26 | 25 MB |
| 再 4 次 暂停→回菜单→进游戏 | 177 | 29 | 26 | 22 MB |

→ 重开与菜单往返**未发现 geometry/texture/program 增长**。

**输入响应 / 跳跃（1440×900，dpr1，无头；采样粒度 = 1 帧）**

| 测量 | 实测 | 说明 |
| --- | --- | --- |
| 按下 → 角色位移 ≥0.05 | 17.7 / 45.0 / 53.4 / 60.1 / 61.2 / 69.1 / 71.7 ms（7 次：W/A/D 与四个方向键） | 无头环境 p95 帧 33ms，受帧间隔量化；**真机需复测**，目标收敛到 ≤50ms 或 ≤2 帧 |
| 松开 → 速度 ≤0.02 | 86.3 – 124.8 ms；滑行距离 0.033 – 0.129 | 地面摩擦 56/s，5.2 速度理论停住 93ms |
| 最大移速 | 5.2（全部 7 次） | 与 `MOVE_SPEED` 一致 |
| 长按 550ms 跳跃 | 峰值 **1.63**，滞空 685 ms，起跳延迟 11.3 ms | 理论峰值 1.707（9.6²/(2×27)），采样未抓到顶点 |
| 短按 60ms 跳跃 | 峰值 **0.96**，滞空 471 ms | 可变跳跃成立（长/短比 1.70） |
| 冰女孩跳跃键 | ShiftRight / Numpad0 / NumpadEnter 均起跳（延迟 9.4–25.4 ms） | README 承诺的三套键位都通 |
| 输入隔离 | 方向键使火男孩位移 0.000；WASD 使冰女孩位移 0.000；`scrollY` 0 | 负向断言成立 |

**流程与状态**

| 项 | 实测 |
| --- | --- |
| 过关 → 过关面板弹出延迟 | 1251 / 991 / 962 ms（设计 0.95s + 帧） |
| 死亡 → 复活 | 0.9s 后回到安全点 (3.50, 0, 4.00)，无敌 0.83s；`deaths` 1→ 正确，toast 文案「冰女孩碰到了熔岩！」 |
| R 重开 | time 0.52s、deaths [0,0]、gems 0、triggers 0、HUD 计时 `00:00` |
| 暂停 | `state.time` 增量 0.0000；暂停中按住 W/Space 420ms 后恢复，位移 0.000 / 0.000；渲染 rAF 仍在跑（700ms 43 帧） |
| 失焦 | `window.blur` → 自动暂停且弹出暂停面板（本地）；`Esc` 可恢复 |
| 过关界面按 R / Esc | 无反应（不误触） |
| 刷新页面 | 回到主菜单，`localStorage['emberfrost3d.progress.v1']` 保留（vestibule/aqueduct/sanctum 记录完整） |
| 音频首次手势 | 点击前 `ctx=null`；首次点击后 `ctx.state=running`、`_tone` 调用 9 次、`musicStarted=true`（在 `--autoplay-policy=document-user-activation-required` 下） |
| 静音 | `M` → muted=true、`localStorage['emberfrost3d.muted']='1'`、按钮 aria-label 切到"开启音效"；再按恢复 |
| 键盘切章 | 菜单按 `3` → 右侧标题"熔心圣所"、激活 pill=2、副标题同步 |

**联机（双上下文，同机 localhost）**

| 项 | 实测 |
| --- | --- |
| 建房 / 小写房间码输入 | 生成 `8LMP`；输入 `8lmp` 自动转大写并加入成功；建房后 `rooms=1 players=2` |
| 本人键位卡 | 房主 `hud online own-fire`，`#hint-water` display:none；队友 `own-water`，`#hint-fire` display:none（与 README 一致） |
| 双向同步 | 队友→房主 dx +2.11（350ms）；房主→队友 dx −2.02（350ms） |
| 延迟显示 | 房主 2 ms / 队友 13 ms（chip 可见，11px） |
| 队友用 WASD | 有效（联机下两套键位均可控自己角色） |
| 离开确认 | Esc → `leave-confirm`；`Esc` 可取消回 playing；按钮「继续游戏/离开房间」文案正确 |
| 房主刷新页面 | 队友收到「房主离开了房间」弹窗（说明房主已解散房间）；房主回菜单且 `online.roomId=null`；`rooms=0` |
| 队友硬断线（直接 `ws.close()`） | 房主 **127 ms** 内收到「队友离开了房间」；队友侧显示「与服务器的连接已断开」；`rooms=0` |
| `/health` 收尾 | `{"rooms":0,"players":0}`（两页都回菜单后） |

**分辨率布局审计（clipped = 有元素超出视口；small = 可见文本字号 <11.5px）**

| 视口 | 菜单 | 游戏内 | 过关面板 | 大厅 |
| --- | --- | --- | --- | --- |
| 1440×900 | 无裁剪；foot 11px/alpha .42；小字 7 处（9.5–11px） | 提示 2 行未截断（579/579px），与两张键位卡重叠 0 px；小字 8 处（10–11px） | 面板 560×493 居中，无裁剪 | — |
| 1280×720 | 无裁剪；foot y 628–646 可见 | 键位卡可见（>1180），提示 640 宽，无重叠 | — | — |
| 1024×768 | 无裁剪，foot 可见 | **键位卡 display:none**；提示 760 宽居中 2 行 | — | — |
| 800×600 | 无裁剪（hero 止于 y=357，foot 隐藏） | **键位卡 display:none**；HUD 顶变两行 h=94；提示 760×58，字号 11.5px | 面板 560×466，按钮全在视口内 | **`.lobby-foot` bottom=605.2 > 600，被裁** |

### 2.3 未覆盖 / 未验证范围

- 真机 GPU 帧率与长时间稳定性（本报告帧率来自无头环境 4s 静置采样，仅作相对基线；长帧 max 116.7ms 已观察到但未定位是着色器编译还是 GC）。
- 音频听感（响度平衡、UI 音与 BGM 是否互相压住）——无法在无监听环境评定；只验证了"有没有被调度"。
- 手柄（Gamepad）——README 已声明未实机验证，本轮同样未测。
- Firefox / Safari、移动端/触屏（640px 及以下断点）、真实浏览器缩放（Ctrl+/−）未直接测；用 1024/800 窄窗等效覆盖了 ≤1180 断点。
- 跨机/公网延迟、丢包下联机手感（只测了 localhost RTT 2–13ms 与硬断线）。
- 服务端异常输入洪泛（`sanitizeInput` 白名单已读代码，未做压测）。
- 三关以外的关卡（不存在）。

### 2.4 截图清单

**本次重拍的既有验收截图（`shots/e2e-*.png`，已被 e2e 脚本覆盖为当前版本）**：`e2e-01-menu` / `e2e-02-menu-ch2` / `e2e-03-game-l1-start` / `e2e-04-game-l1-moved` / `e2e-05-pause` / `e2e-06-death-toast` / `e2e-07-win-l1` / `e2e-08-game-l2-start` / `e2e-09-game-l3-start` / `e2e-10-win-l3` / `e2e-11-menu-ch3` / `e2e-online-01..08` / `e2e-online-play-01..05`。

**本次新增基线截图（`shots/qa-baseline-*.png`，打磨前后对比请用这一组）**：

| 文件 | 内容 |
| --- | --- |
| `qa-baseline-menu-1440.png` | 主菜单 1440×900（含 foot 低对比、右下章名与场景重叠） |
| `qa-baseline-game-intro-1440.png` | 开局章节标题（约 1.8s 仍在中，含提示条/键位卡） |
| `qa-baseline-game-1440.png` | 第一章游戏中 1440×900 |
| `qa-baseline-pause-1440.png` | 暂停面板 |
| `qa-baseline-death-toast-1440.png` | 失误瞬间：toast + 边缘闪屏；**冰女孩直接消失无过渡** |
| `qa-baseline-win-1440.png` | 第一章过关面板（2 星） |
| `qa-baseline-l2-1440.png` | 第二章开局（提示文本 71 字） |
| `qa-baseline-win-l3-1440.png` | 第三章"全部通关"结算 |
| `qa-baseline-menu-800.png` | 主菜单 800×600 |
| `qa-baseline-game-800.png` | 第一章 800×600（**无键位卡**，提示条全宽） |
| `qa-baseline-win-800.png` | 过关面板 800×600 |
| `qa-baseline-lobby-800.png` | 大厅 800×600（**底部连接状态被裁**） |
| `qa-baseline-game-1280.png` | 第一章 1280×720 |
| `qa-baseline-game-1024.png` | 第一章 1024×768（**无键位卡**） |
| `qa-baseline-online-host-1440.png` | 联机房主视角（只显示火男孩卡；**无离开房间按钮**） |
| `qa-baseline-online-guest-1440.png` | 联机队友视角（只显示冰女孩卡 + ping chip） |
| `qa-baseline-online-hostleft-1440.png` | 房主刷新后队友侧弹窗「房主离开了房间」 |
| `qa-baseline-online-peer-disconnected-1440.png` | 队友断线后房主侧弹窗「队友离开了房间」 |

---

## 3. 缺陷 / 体验问题表

> 归属域：玩法 / 美术 / 动画 / 特效 / 音频 / 程序 / UI文案。`【打磨项】` 表示非 bug 但属本轮增值范围。

| ID | 级别 | 类型 | 现象 | 复现步骤 / 证据 | 期望 | 归属域 |
| --- | --- | --- | --- | --- | --- | --- |
| QA-01 | **S2** | 真缺陷 | 冷启动首帧 6.3s（FCP 5.9s），其中 load 仅 1.1s，load→FCP 之间 4.76s 主线程无任何绘制（推断为 module 执行期的渲染器初始化/着色器编译占住主线程，未做 profile 定位，实现方可用 Performance 面板确认）；boot 遮罩只有静态「正在点亮神庙…」，无进度/无骨架。热 reload 仅 0.94s。dpr=2 时冷启动 9.2s。 | 全新浏览器 profile 打开 `http://127.0.0.1:8787/`，`performance.getEntriesByType('paint')` FCP=5904ms，`#boot.is-done` 6338ms；`qa-boot.mjs` 输出 cold1/warmReload/warm2/dpr2 | 冷启动首帧 ≤2.5s，或启动期给出可见进度（阶段文案/进度条）且不阻塞输入；至少不要让用户看到 5s 不动的静态文字 | 程序 / UI文案 |
| QA-02 | **S2**【待确认】 | 真缺陷（性能） | dpr=2（Retina/高缩放常见）时画布 2304×1440 = 3.32M px，`setPixelRatio(min(dpr,1.6))` + composer 3 个 pass（含 UnrealBloom）；同机实测 18.6fps（p50 50ms，54/56 帧 >33ms），dpr=1 为 53.4fps。 | 探针 E：`deviceScaleFactor:2` 打开→`#btn-local`→静置采样 3s；`renderer.info` 显示 pixelRatio=1.6、size [2304,1440]；对比 dpr=1 的 53.4fps | 高 DPI 下仍 ≥50fps（或按 DPR 自适应：像素比上限 1.25 / bloom 半分辨率 / 高 DPR 关闭 bloom），并给出真机标定值 | 程序 / 特效 |
| QA-03 | **S3** | 真缺陷（死 UI） | 联机对局中"离开房间"按钮**永远不显示**：`index.html` 中 `#btn-leave-room` 带 `is-hidden`（`display:none !important`），`main.js` 只绑定 click、从不 `show()`；实测 online 下 `display:none`。纯鼠标玩家没有退出入口，只能按 `Esc`；不知道 Esc 的玩家只能刷新页面，刷新会触发对端"房间解散"提示。 | 双开建房→开始→房主/队友 `getComputedStyle('#btn-leave-room').display === 'none'`；截图 `qa-baseline-online-host-1440.png` 顶栏只有音量键 | 联机对局中露出"离开房间"按钮（点击走 `openLeaveConfirm`），鼠标与键盘都能退出 | 程序 / UI文案 |
| QA-04 | **S3** | 真缺陷（可读性） | 视口宽 ≤1180px（含 1024×768、800×600、半屏窗口）时，`@media (max-width:1180px) .hud-bottom .control-card{display:none}` 把两张键位提示卡整块隐藏；提示条只剩玩法长句，没有任何键位映射；而菜单/大厅的键位提示也已滚动出屏（800×600 下 `.menu-foot` 隐藏）。 | 1024×768、800×600 进本地游戏：`#hint-fire` / `#hint-water` `display:none`；`qa-baseline-game-1024.png`、`qa-baseline-game-800.png` | 窄窗至少保留一条紧凑键位行（如提示条下方一行 `WASD/空格 · ↑←↓→/右Shift`），或提供 HUD 内可展开键位提示 | 程序 / UI文案 |
| QA-05 | **S3** | 真缺陷（对比度） | 主菜单脚注 `.menu-foot`：`font-size 11px`、`color rgba(224,213,226,0.42)`，位于 y≈748 正好叠在 3D 场景的浅色地砖上，实拍几乎不可读；右下 `.side-caption`（"01 / 余烬前庭 / EMBERFROST TEMPLE"）与 3D 场景蓝色宝石/传送门亮部及角色重叠，主标题数字"01"压在亮地砖上。 | `qa-baseline-menu-1440.png`；computed: fs 11px、color rgba(224,213,226,.42)；`.role-cards` bottom=734.6、`.menu-foot` y=748.6、`.menu-side` x=1230.7 y=673.6 | 脚注提到可用对比度（≥ 4.5:1 观感：提高 alpha 或加局部深色底/把 attract 镜头构图让出右下与左下角）；右下章名区保证不被场景亮部切过 | 美术 / UI文案 |
| QA-06 | **S3**【打磨项】 | 可读性 | HUD 小字密集且承载关键信息：`.hud-mode` 10.5px（联机时显示"联机 8LMP · 你是火男孩"，是身份/房间码唯一出处）、`.gem-label` 10px、`.control-head em` 10px、`.control-head`/`.keycap` 11px、`.keys-note` 10.5px、`.hud-chapter` 11px、`.level-hint` 12px/19.8；菜单里 `chapter-info small` 10px、`role-head small` 10.5px、`eyebrow` 10.5px、`side small` 9.5px、800×600 断点下 eyebrow 9px。1440×900 实拍下顶部时长/身份栏明显偏小。 | `qa-baseline-game-1440.png`、`qa-baseline-online-guest-1440.png` 顶部区；探针 small 清单（第 2.2 节） | 关键信息（你是谁 / 关卡名 / 计时 / 宝石数 / 键位名）≥12px 且对比度不低于正文 0.8 档；装饰性英文 eyebrow 可保留小字 | UI文案 / 美术 |
| QA-07 | **S3** | 真缺陷（窄窗溢出） | 800×600 下联机大厅创建房间后：`.lobby-panel` 高 552、bottom=576，但内容 `.lobby-foot` bottom=**605.2**、`#lobby-conn-status` y=589–605 → 底部整行"联机服务已连接 · 60Hz 模拟/30Hz 快照"被裁出视口，玩家看不到连接状态。 | 800×600 → 联机大厅 → 生成房间码；探针 B：clipped 列表含 `.lobby-foot`、`#lobby-conn-status`、`#lobby-conn-text`；`qa-baseline-lobby-800.png` | 800×600 面板内容完整落在视口内（收紧 padding/隐藏 `.lobby-foot-note` 已隐藏但 foot 仍溢出；或面板 `max-height:calc(100vh-32px); overflow:auto`） | 程序 / UI文案 |
| QA-08 | **S3**【打磨项】 | 反馈缺失 | 失误瞬间角色**直接消失**：`characters.js:340-343` 中 `if (!active \|\| !p.alive) { ch.root.visible = false; return; }` → 死亡当帧整帧隐身，场景里只剩火男孩；复活后 `invuln > 0.45` 期间还有 `floor(time*22)%2` 的 **22Hz 整帧隐身闪烁**（`characters.js:345-347`，`blink` 时连姿态都 `return` 不更新）。整个过程只剩顶部 toast「冰女孩碰到了熔岩！」+ 100ms 边缘闪屏，0.9s 后在安全点凭空出现。 | `qa-baseline-death-toast-1440.png`（死亡后场景只剩火男孩）；`characters.js:340-347`；实测 `deaths` 1→ 正确、0.9s 后复活、`invuln` 0.83s | 死亡 0.9s 内至少有可读的过渡表现并与闪屏/提示同帧触发。**已定责双来源**：死亡侧 动画规格 A10②（0.16s 塌陷：压扁+上浮 0.22+轻转，`death` 后角色可见 ≥8 帧）；重生侧 特效 VFX-10 `ch.shield` 加法 sprite（3Hz 脉动）+ 动画 0.18s 缩放弹入（`root.visible` 恒 true，`rig.scale` 0.55→≥1.05→1.0），彻底删掉 22Hz 整帧隐身 | 动画 / 特效 |
| QA-09 | **S4** | 真缺陷（可访问性） | 四个弹窗（`#pause-modal`、`#win-modal`、`#peer-modal`、`#lobby-overlay`）均无 `role="dialog"` / `aria-modal="true"`；打开后焦点停留在 `BODY`（实测 pause、win、leave-confirm 的 `document.activeElement` 均为 BODY），无焦点圈定，Tab 顺序仍先穿过 HUD 图标按钮（暂停时 Tab 首个目标不是"继续游戏"）。 | 探针 A pauseAudit/winFlow、探针 D leaveConfirm：`role:null, ariaModal:null, focused:"BODY"` | 弹窗补 `role="dialog" aria-modal="true" aria-labelledby`，打开时把焦点移到主按钮（如"继续游戏"/"下一章"），关闭时归还 | 程序 / UI文案 |
| QA-10 | **S4** | 死代码 / 反馈缺 | 模拟层发出 `platformEnd`（桥/升降台/闸门到位），`main.js processEvents` 没有对应分支 → 机关到位只有运动过程音/光，没有"落位"收尾反馈；`progress.js` 的 `clearProgress` 导出但无人调用。 | `Simulation.js:331-333` 发 `platformEnd`；`main.js:327-378` 无该 case。**已合并**：与 `音频打磨规格-v1.md` §A-04(a)、`特效打磨规格-v1.md` 第 2 条（VFX-04）合并为**一个实现批次**。QA 裁定唯一落点：**特效**只在 `GameRenderer.handleEvent` 内加 `case 'platformEnd'`（`main.js:331` 已对每个事件统一先调 `renderer.handleEvent(ev)`，不需改调用顺序、不需二次分发）；**音频**在 `main.js` `processEvents` 的 `switch` 内加 `case 'platformEnd'`（调 `audio.play('platformStop')`）；不新增第三处调用，三域验收分别签、实现与回归合并一次。 | 到位瞬间补轻量落位音/微光/震动（VFX-04：贴地尘环 12 粒 + 4 粒金刻度 + 0.035 震屏；回位 6 粒尘无震屏）；或明确删掉该死事件避免误导后续维护（`clearProgress` 同批清理或接入 UI） | 音频 / 特效 / 程序 |
| QA-11 | **S4** | 基线资产过期 | 本次运行 e2e 之前，仓库里 `shots/e2e-online-04-host-game.png` 等旧图与当前实现不一致（旧图联机画面同时显示火/冰两张键位卡；实测联机只显示本人卡）。说明仓库存量验收图曾经滞后于代码。 | 对比本次重拍的 `e2e-online-04`/`qa-baseline-online-host-1440.png`（单卡）与运行前旧图 | 打磨后所有对比图以本次重拍为准；"打磨前后同机位对比"须用同分辨率同脚本重拍，不引用历史图 | QA / 流程 |
| QA-12 | **S4** | 文档偏差 | `/health` 的 `players` 是 `wss.clients.size`（WebSocket 连接数）而非房内玩家数：实测房间里已 0 人、还有空闲连接时返回 `rooms:0, players:1`。运维看板容易误判"还有人玩"。 | 离开房间后 `curl /health` → `{"rooms":0,"players":1}`，直到页面关闭才归 0 | 字段改名为 `connections` 或改为统计在房人数；README 4.3 同步 | 程序 / 文档 |
| QA-13 | **S4**【待确认】 | 体验 / 文案 | 菜单脚注承诺"每关自动留存最佳用时"，`localStorage` 确实写了 `bestTime/bestDeaths/plays`，但**任何界面都无法回看**：最佳成绩只在过关面板出现一次，回主菜单/选章后看不到（章节 pill 不显示星数或最佳用时）。 | `qa-baseline-menu-1440.png`（三张章节 pill 无记录信息）；本地记录见 `afterReload.ls` | 至少在章节 pill 或选章副标题显示"★×2 · 01:12"，或把脚注文案改为"过关时记录本机最佳用时" | UI文案 / 玩法 |

**本轮未发现 S1 阻断缺陷**；以下为已核对为"不是缺陷"的疑点，避免后续误报：
- 联机双卡显示 → 实测为误读旧截图；当前只显示本人卡（见 QA-11）。
- 横移 300ms 位移超过 5.2×0.3s → 是角色已跑出平台边缘进入空气中（AIR_FRICTION 5 几乎不减速）后继续滑行，非速度 bug。
- 过关界面按 `R`/`Esc` 无反应、暂停时 rAF 仍在跑（只重绘不推进模拟）→ 均符合预期。

---

## 4. 打磨后的验收清单（可直接勾选）

> 复跑入口：`npm test`；`BASE_URL=http://127.0.0.1:8787/ node scripts/e2e-local.mjs` / `e2e-online.mjs` / `e2e-online-play.mjs`；`curl -s http://127.0.0.1:8787/health`。每个域验收前先 `npm run build` 并重启 8787（若本轮改了 `src/`），否则 e2e 测的是旧 `dist/`。
> 级别标注：**【0】**= 必须保持为 0/不变的负向项；**【M】**= 必须机器复核的数值项。

### 4.1 程序（全域守门）

- [ ] 【0】`npm test` 14/14 全过（允许新增用例，不允许减少/跳过）；其中"三关脚本零死亡通关""酸液河不可强跳""过关冻结""快照确定性"保持通过。
- [ ] 【0】三套 E2E 全部 PASS 且 `exit 0`；三份日志里 `console.error` / `pageerror` / `ASSERT FAILED` 计数为 **0**。
- [ ] 【0】联机测试结束后 `/health` 的 `rooms === 0`；`players` 归 0（若保留现语义，须是页面关闭后归 0）。
- [ ] 【0】首次加载网络请求仅同源 3 条（html/css/js），**外部请求 0、失败请求 0**（零外部素材承诺）。
- [ ] 【0】`npm run build` 无新增警告（chunk 体积仍 <1.6MB 阈值），`dist/` 与 `src/` 同步（构建时间戳晚于最后一次改 src）。
- [ ] 【M】冷启动首帧（全新 profile → `#boot.is-done`）≤ 2.5s，或启动期存在非静态进度反馈（帧内截图可见进度元素）；热 reload ≤1.2s。
- [ ] 【M】dpr=2 @1440×900 游戏内静置 fps ≥ 30（目标 50），且 p95 帧 ≤ 33ms；dpr=1 不低于本次基线 53.4fps（同机同法）。
- [ ] 【M】内存：6 次 `R` + 4 次 暂停→菜单→再进 后 `renderer.info.memory` 的 geometries/textures/programs 不高于首次进游戏（基线 180/29/26，实测末值 177/29/26）。
- [ ] QA-03：联机对局中 `#btn-leave-room` 可见（`display !== 'none'`），点击弹出离开确认，确认后自己回菜单、对端收到「队友离开了房间」或「房主离开了房间」，`rooms=0`。
- [ ] QA-09：四个弹窗具备 `role="dialog"` + `aria-modal="true"`；打开后 `document.activeElement` 落在弹窗主按钮；`Esc` 行为不回归。
- [ ] QA-12：`/health` 字段语义与 README 4.3 一致。

### 4.2 玩法（数值/规则不得因打磨漂移）

- [ ] 【0】最大移速仍为 5.2；长按跳跃峰值 1.63±0.05（理论 1.707），短按峰值 0.96±0.08 —— 长/短比 ≥1.5（可变跳跃仍成立）。
- [ ] 【0】元素免疫/克制不变：火男孩踩熔岩无伤且吃掉熔岩池里的红宝石；冰女孩进熔岩死亡并回到最近安全点；酸液双方致命。
- [ ] 【0】输入隔离：方向键不移动火男孩（位移 0.000）、WASD 不移动冰女孩（0.000）；`scrollY === 0`。
- [ ] 【0】暂停中按住 W/Space 后恢复，位移 0.000 且不触发起跳；暂停时 `state.time` 增量 0.0000。
- [ ] 【0】`R` 重开清空 deaths/gems/triggers、time<1.2；暂停中 `R` 可重开并隐藏暂停面板。
- [ ] 【0】三关出口坐标/机关数据未改（`levels.js` 只允许改 hint/decor 类字段；任何 `solids/hazards/pads/platforms/exits/gemPositions` 改动必须重跑三关 bot 通关并更新本报告数据）。
- [ ] 【0】评星：0 次 3 星、≤2 次 2 星（实测 1 次失误 = 2 星，`aria-label="关卡评价：2 星（共 3 星）"`）。
- [ ] QA-13：章节 pill 显示记录，或脚注文案与实际一致。

### 4.3 动画

- [ ] 【0】角色可见/落地/起跳无穿模、无卡在地面；起跳延迟 ≤50ms（本次 9.4–25.4ms）。
- [ ] 【0】可变跳跃视觉与逻辑一致（短按不出现"跳满再急停"的断层）。
- [ ] 【0】桥/升降台/闸门运动期间站在上面的玩家随平台同步移动（不滑落、不被抖动甩出）；平台到位后玩家 `grounded` 且 `groundId` 指向平台。
- [ ] QA-08：失误后 0.9s 内存在可读的角色过渡表现，复活出现位置与 `safeX/safeZ` 一致。验收断言（按动画规格 A10② / VFX-10）：`death` 事件后角色 `root.visible` 仍为 true 且可见 **≥8 帧**（0.16s 塌陷轨迹：压扁 + 上浮 0.22 + 轻转）；复活后 `root.visible` **恒 true**（22Hz 整帧隐身已删除），`rig.scale` 有 0.55→≥1.05→1.0 轨迹；按 `death → 0.3 / 0.6 / 0.9s` 三帧截图对照 `shots/qa-baseline-death-toast-1440.png`。
- [ ] 降档档位判据（动画规格 A2）：**必须是静态档**，不得按 runtime fps 每帧重算（本次实测首帧/切关存在 116.7ms 长帧，会被误触发来回抖档）。判据应为 `window.devicePixelRatio >= 1.5 || canvasW*canvasH >= 2.0e6` → low；**不要用 `renderer.getPixelRatio()`**——它是 `min(dpr, 上限)` 之后的值，一旦 DPR 上限被调成 1.2，dpr=2 的机器会得到 1.2 且画布 1.87M px 而被误判成 high（Retina 上跑高频步态）。本机实测：dpr=1 → high（1.30M px），dpr=2 → low（3.32M px），dpr=1.25（若采纳上限 1.25）→ 2.025M px，处于阈值边缘，须用 `devicePixelRatio` 兜底。
- [ ] 落地分级（动画 A5 / 特效 VFX-08 **同一阈值**）：`s = clamp((v - 4.5) / 10, 0, 1)`，触发阈值 `s >= 0.05`，即**落点速度 < 5.0（落差 < 0.46 u 的台阶）不得触发挤压动画、也不得出尘环**（负向项，防止"身体没动但一圈粒子"的错拍）。锚点：满跳落点 `sqrt(2·27·1.63)=9.38 → s≈0.49`、短跳 `7.20 → 0.27`、3.4 u 坠落 `13.55 → 0.90`、0.3 u 台阶 `4.02 → s<0 不触发`；轻/重的主判据是停段时长与总时长，不是幅度。
- [ ] 可见性守卫（动画 A10②）：两级结构 `if (!active) { root.visible=false; return; }` → `if (!p.alive) { if (deathT > 0) { 消散 0.16s; return; } root.visible=false; return; }`；只删 `characters.js:345-347` 的 blink 两行与 `if (blink) return`，`:340-342` 不动 → 菜单 attract / 暂停 / 过关不出现站桩角色。0.16s 消散结束后到复活（0.9s）之间角色不可见是允许的，这段的可读性由 VFX 侧粒子/环承担（验收口径是"death 后可见 ≥8 帧"+"0.9s 内存在可读过渡"，不要求全程可见）。
- [ ] 镜头：震屏/过场后 `camera.position` 与 `lookAt` 回到稳定构图，菜单 attract 镜头不把亮部压到左下脚注与右下章名区（QA-05）。

### 4.4 特效

- [ ] 【0】三个 composer pass 全开时 dpr=1 帧率不低于本次基线（53.4fps，同机同法）；dpr=2 见 4.1。
- [ ] 【0】宝石/解锁/符文/toast 触发时无粒子池泄漏（连续触发 20 次后 particles 活跃数回落、`renderer.info.memory.textures` 不增长）。
- [ ] 死亡闪屏与 toast 同帧出现（间隔 ≤1 帧）；toast 不压住顶部 HUD（实测 gap 14px，保持 ≥8px）。
- [ ] 过关庆祝（VFX-01）：`won` 后 **0.35s 截图**（过关面板未出）应可见左右对称礼花；余韵约束从**弹窗出现时刻**起算（`onWinModalShown` 置位，只停主爆不切余韵；未接时以 `celebrateT > 0.95s` 兜底），弹窗后主爆生成计数 = 0、余韵 ≤8 粒/秒 —— 因为实测弹窗延迟 962–1251ms 有 ~300ms 抖动，固定 t 会在长帧时切掉主爆。
- [ ] `platformEnd`（VFX-04）：平台到位帧应有端点贴地尘环（12 粒 + 4 粒金刻度 + 0.035 震屏），回位 6 粒尘无震屏。
- [ ] `padOff` 预警判据（VFX 修订）：**负向项** —— 「桥上/升降台上无人、机关被松开」时不得触发橙红脉冲与 0.04 震屏；判据为「存在 `alive && grounded && groundId === 被该 pad 驱动平台的 def.id` 的玩家」，与 GD-02① 同一布尔同帧。
- [ ] L3 圣台：松手后 0.2s 内 pad 环应有 3Hz 橙红脉动（视觉可读性回归）。
- [ ] QA-10：机关到位（`platformEnd`）有对应轻量反馈，或该事件已从模拟层移除。

### 4.5 音频

- [ ] 【0】首次点击/按键后 `audio.ctx.state === 'running'` 且 `musicStarted === true`；`M` 切换写 `localStorage['emberfrost3d.muted']` 并在刷新后保持；静音按钮 `aria-label` 随状态切换。
- [ ] 【0】静音后所有 SFX/BGM 走 master gain=0（不得存在绕过 `master` 的直连节点）；取消静音后音量恢复，不需要刷新。
- [ ] 【0】新加音效不得与 BGM 抢占同一时段导致削波（用 `OfflineAudioContext` 或 AnalyserNode 峰值 ≤0 dBFS 粗测；听感由人工确认）。
- [ ] 新增/调整的音效在文档 `音频打磨规格-v1.md` 中逐条有"触发事件 ↔ 音色/时长/音量"对照，且事件名存在于 `processEvents`。
- [ ] 未覆盖：响度平衡与听感仍需人工在本机扬声器确认（交付说明须写明）。

**音频专项客观读数（引用 `docs/音频打磨规格-v1.md` §10 / §A-10，实现后按此勾）**

- [ ] 【0】底层守门不变：`npm test` 14 项 + `npm run build` 全绿；**音频改动本身**不得触碰 `src/game/sim/*`、`server/*`、`tests/*`、`scripts/*`、`package.json`、`index.html`、`src/style.css`（只在 `audio.js` 与 `main.js` §9 调用点落地）。口径已与 `音频打磨规格-v1.md` §9 末/§11 对齐：该条款**只约束音频改动**；经制作人裁决的其它域改动（QA-01 启动进度反馈、QA-03 `#btn-leave-room`、QA-04 窄窗键位卡、QA-07 800×600 大厅裁切、`is-unavailable` 样式）不受此条约束，不得援引它判越界。越界判定最终由 QA 复核。
- [ ] `window.__emberfrost.audio.stats()` 字段齐全：`ctxState / muted / failed / musicStarted / phrases / musicGainDb / limiterReductionDb / voices / created / released / dropped / hums / rumble / stepCount / airGain / posted / musicTimerAlive`；`meter()` 返回 `peakDb / rmsDb`。
- [ ] 连按跳跃 30 次后 `created − released ≤ 24`（无节点泄漏）；同帧双 `unlock()` 第二声延迟 0.30s。
- [ ] `platformEnd → platformStop` 一对一（与 QA-10 合并验收：事件必须被消费。裁定落点：特效只在 `GameRenderer.handleEvent` 加 case，音频只在 `main.js` `processEvents` 的 switch 加 case，不新增第三处调用、不重复分发；三域验收分别签、实现与回归合并一次）。
- [ ] 死亡后 200ms `musicGainDb ≤ −4 dB`（BGM 让位给死亡音）；重开/回菜单/过关 0.5s 后 `hums` 为 `[]`。
- [ ] 静音状态刷新页面后 `musicStarted === false` 且 `created === 0`（音频规格 §10 第 14 条：纯读数项。**基线现状为 musicStarted=true、静音只写 `localStorage`**，故此项为本轮新增要求，需实现后由 QA 复核）。
- [ ] 电平层级对照 §6 目标：`death −8.2 > land(hard) −10.9 > gem −13.6 > jump −14.9 > step −23.6`；`picking/drone/wind` 目标 −30.2/−23.5/−34.0；现基线 −31…−21 dBFS 记入交付说明作为前后对比。
- [ ] 规格 §10 表 13 条"待实机听感确认"中第 **2、3、5、6、8** 条列入人工走查（由制作人/音频负责人在本机扬声器确认，QA 只签到"已走查/未走查"，不判听感好坏）。

### 4.6 美术 / 渲染可读性

- [ ] QA-05：`.menu-foot` 实际像素对比度可读（建议 alpha ≥0.62 或加局部深底）；实拍 1440×900 下"支持手柄 · 每关自动留存最佳用时 · …"整句可读。
- [ ] QA-05：`.side-caption`（01/章名/英文）与 3D 场景亮部不重叠（截图对比 `qa-baseline-menu-1440.png`）。
- [ ] QA-06：跨三章主题（紫夜/深蓝/酒红）检查 HUD 顶栏与底部提示条文字对比度一致，不出现"某章背景太亮导致提示看不清"。
- [ ] 【0】零外部资源：不得引入图片/字体/音频文件；贴图仍由 Canvas 程序化生成。
- [ ] 三关 + 主菜单 + 结算 + 暂停 + 大厅各出一张与 `qa-baseline-*` 同分辨率的打磨后截图，供成品对比。

### 4.7 UI / 文案

- [ ] QA-04：1024×768 与 800×600 下进入游戏，键位映射在 HUD 上可见（或一键可展开）。
- [ ] QA-07：800×600 大厅创建房间后 `.lobby-foot` 完整可见（`bottom ≤ 600`），clipped 列表为空。
- [ ] 【0】所有可见按钮/输入框有可读名称（探针 `unnamed` 计数 0）；`input#join-code` 有 `<label for>`。
- [ ] 【0】错误文案齐全：错误房间码 → 含"房间不存在"且按钮恢复可用；非 4 位/非法字符 → "请输入 4 位房间码（字母和数字）"；未起联机服务 → "无法连接联机服务…"；小写输入自动转大写。
- [ ] 【0】禁用态：队友未加入时 `#btn-start-online` disabled 且文案"等待队友加入…"；加入后文案"开始试炼"。
- [ ] 【0】文案无占位符/无 TODO/lorem/"待补"；截图里不出现 `----`（除未建房时设计值）或错别字；中英混排标点统一（本次发现：`gem-label` 等处均为中文全角，新增文案沿用）。
- [ ] 提示条：三关 hint 在 1440×900 仍为 2 行且不截断（实测 l1/l2/l3 文本 579/579 宽、40px 高，无 `scrollWidth > clientWidth`）；若文案变长，必须复测 1024/800 两档。

### 4.8 分辨率 / 交互回归方法（每次打磨收尾跑一遍）

1. **布局审计**：对 1440×900、1280×720、1024×768、800×600 四个视口分别执行"菜单 → 进本地第 1 章（等 1.8s）→ 强制过关 → 过关面板 → 回菜单 → 联机大厅 → 建房"；每步取 `getBoundingClientRect()` 检查 `bottom ≤ innerHeight && right ≤ innerWidth`（clipped 必须为空），并检查关键 selector 的 `getComputedStyle().fontSize ≥ 11.5px`（装饰性 eyebrow 例外）。
2. **交互脚本化**（与本次探针同法）：`page.keyboard.down/up` 对 `KeyW/A/S/D`、`ArrowUp/Down/Left/Right`、`Space`、`ShiftRight`、`Numpad0`、`NumpadEnter`、`Escape`、`KeyP`、`KeyR`、`KeyM`、`Digit1/2/3` 全键位覆盖；采样表 = 每帧 `[t, x, y, z, vx, vy, vz, grounded]`，算"按下→位移≥0.05 的毫秒数""松开→速度≤0.02 的毫秒数""峰值高度""滞空时间"；与本次基线表（第 2.2 节）逐项对比，劣化 >20% 视为回归。
3. **状态断言**：暂停 `time` 增量 0；重开 `deaths/gems/triggers` 归零；失焦自动暂停；过关面板 0.95s±0.3s 弹出；刷新后 `localStorage` 保留；音频首手势 `ctx.state==='running'`。
4. **联机**：双上下文 `create → lowercase join → start → 双向同步 → leave-confirm → Esc 取消 → 房主 reload → 对端弹窗 → /health rooms=0`；再加一次 `ws.close()` 硬断线（对端 2s 内提示、`rooms=0`）。
5. **性能**：`requestAnimationFrame` 连续 4s 采样算 fps/p50/p95/max/>33ms 帧数，dpr=1 与 dpr=2 各一次；`renderer.info.memory` 在"6 次 R + 4 次菜单往返"前后对比。
6. **对比图**：打磨后重拍同一组 `qa-baseline-*` 机位（同名 + `-after` 后缀），逐张人工比对；不使用打磨前的 `e2e-*.png` 作为对照（见 QA-11）。

---

## 5. 已知边界复核（本轮不修，仅记录）

| 边界 | 复核结论 | 是否本轮处理 |
| --- | --- | --- |
| 3 个关卡、无新关卡 | 与 `打磨对齐单-v1.md` 一致，`LEVELS.length === 3`，菜单三 pill 与 `1/2/3` 写死 | 不修 |
| 联机掉线/刷新不自动重连、无账号/匹配/观战/聊天 | 实测：房主 reload → 队友只收到解散弹窗并回菜单；`onlineSession` 无重连逻辑 | 不修（README 7 已声明） |
| 联机无"单机式暂停"：离开确认期间服务器继续推进 | 实测 `leave-confirm` 期间 `onlineSession.sendInput(blankInput())`，角色紧急停在原地；与文档"约几秒可能停在平台边缘"一致 | 不修 |
| 房间/记录不跨设备；最佳纪录仅本机 `localStorage` | 实测刷新后记录保留；换浏览器/设备丢失 | 不修 |
| 无触屏适配；窄屏只保证菜单/大厅可用 | 800×600 菜单/大厅可用（QA-07 溢出为独立缺陷，修它不等于触屏适配）；640 以下未测 | 不修（QA-07 单独修） |
| 手柄逻辑已实现未实机验证 | 本轮仍只读代码（`input.js` `_readPad` 映射 0/1/12–15），未实机测 | 不修，交付说明保留"未验证" |
| 单进程内存房间、重启清空、多实例不横向扩展 | `/health` 正常，重启即清空（未在本轮重启，避免打断 8787） | 不修 |
| 零外部资源、WebAudio 合成音乐 | 请求 3 条全同源；音频由 `audio.js` 实时合成，无音频文件 | 不修（打磨新增内容亦须遵守） |
| 音效听感与手柄振动等硬件相关体验 | 无监听环境，未评 | 不修，交付说明须列"未人工听测" |

---

### 附：本轮结论一句话

**功能基线与三套 E2E 全绿，但"绿"不等于"首屏能打"——先用 QA-01/QA-02 解决首帧 6.3s 与高 DPI 18.6fps 的第一印象风险，再补 QA-03 的鼠标退出入口；其余 S3 可读性/窄窗项按域在打磨清单里逐条收口，并用第 4 节清单做回声验收。**
