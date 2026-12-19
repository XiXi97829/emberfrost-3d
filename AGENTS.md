# AGENTS.md · 给接手 AI / 开发者的交接说明

> 本文件写给任何接手修改本项目的 AI 助手或人：先读它 → 再读 `README.md` 与 `docs/` 里的最新规格，然后即可安全改动。
> 所有命令在项目根目录执行；`Bash` 用 `BASE_URL=... npm run ...`，PowerShell 先 `$env:BASE_URL="http://127.0.0.1:8787/"`。

## 0. 一分钟认识项目

- **《冰火人：熔光神庙 3D》**：Vite + Three.js 的低多边形 3D 双人协作解谜平台游戏（受 4399《冰火人》启发、独立实现）。
- **两种模式**：本地同屏 = **第三人称**双人（火 `WASD+空格`；冰 `方向键+右Shift`）；联机大厅（WebSocket 权威服务器）= 两台电脑各控一人、**第一人称**（房主=火男孩、队友=冰女孩；鼠标视角 + 视线相对移动）。
- **6 个章节**（01 余烬前庭 / 02 熔流工坊 / 03 熔心圣所 / 04 赤铜回廊 / 05 寒渊深井 / 06 熔光之巅），协作阶段 2→3→4→5→6→7 递增。每人 3 颗宝石 + 2 个出口。
- **零外部素材**：角色/装饰/贴图/粒子/音效/音乐全部程序化；运行时依赖只有 `three` 与 `ws`；无外链资源请求。
- 环境：Node ≥ 20.19（建议 22），Chrome/Edge（WebGL2）。

## 1. 常用命令

```bash
npm ci                 # 安装依赖（用 package-lock.json）
npm test               # 48 项 Node 单测（含六关零死亡机器人通关），约 4s
npm run build          # 构建 dist/（改 src / index.html / style.css / levels.js 后必须重新构建）
npm start              # 生产服务：静态托管 dist + /ws + /health，端口 8787
npm run dev            # 仅前端热更新（5173，不含联机服务器）
npm run dev:online     # 前端 5173 + 联机 8787（Vite 代理 /ws）

# —— E2E（先 npm run build && npm start；自动找本机 Chrome/Edge，必要时设 CHROME_PATH）——
BASE_URL=http://127.0.0.1:8787/ npm run e2e:local          # 本地六章全流程
BASE_URL=http://127.0.0.1:8787/ npm run e2e:online         # 联机大厅基础
BASE_URL=http://127.0.0.1:8787/ npm run e2e:online:play    # 联机第一人称实战（真实键盘+鼠标锁定，通关第一章）
BASE_URL=http://127.0.0.1:8787/ npm run e2e:fp             # 第一人称专项（64 断言：鼠标视角/限位/视线移动/Esc/死亡黑场/4-6 章实拍/菜单）
BASE_URL=http://127.0.0.1:8787/ npm run audit              # 打磨审计（800×600 布局、静音、dpr 等；较慢，AUDIT_ONLY=layout 可只跑布局）
node scripts/level-preview.mjs                             # 6 章关卡预览截图 shots/levels-v2-*.png
```

> **铁律**：改过 `src/game/sim/levels.js`、`server/` 或协议后，跑联机 E2E 之前必须 `npm run build` **并重启 `npm start`**——服务器直接 import 源码关卡，浏览器加载 `dist/`，版本不一致会出现「出生点旧坐标 / 顶板不触发 / 输入被丢」。

## 2. 代码地图（想改什么 → 去哪里）

| 想改什么 | 文件与入口 |
| --- | --- |
| 玩法/物理/机关判定（60Hz 权威模拟，浏览器与 Node 共用） | `src/game/sim/Simulation.js`、`src/game/sim/constants.js` |
| 关卡布局/机关/宝石/危险区/装饰/提示文案 | `src/game/sim/levels.js`（纯数据驱动：`floorRect/floorBlock/makeLevel`；平台用 `a/b` 端点 + `w/d/h/speed/requires`） |
| 第一人称数值与视角数学（唯一数值出处） | `src/game/fp.js`（`FP` 常量表、`applyMouseLook`、`booleansToWorld`、`spawnYaw`、`FpLookController` 指针锁定） |
| 第一人称相机/隐藏自己模型/过关回第三人称/震屏/性能读数 | `src/render/GameRenderer.js`：`setFirstPerson`、`_updateFpCamera`、`fpPerf()`、`projectPoint`、`_addDecorItem` |
| 角色模型与脚下光效（hideSelf 时保留 `fpAura`） | `src/render/characters.js` |
| 联机会话/输入/协议/大厅/点击锁定/Esc/准星提示/队友指示器/黑场 | `src/main.js`（`handleStartedOnline`、`syncFpChrome`、`updateAllyIndicators`、`onGlobalKeyDown`）、`src/game/net/OnlineSession.js`、`server/index.mjs` |
| HUD 状态胶囊/首步动作条/机关标签 | `src/game/hudState.js`（`PAD_INFO`、`FIRST_ACTIONS` 按关卡 id） |
| 界面结构/样式 | `index.html`、`src/style.css`（第一人称层序与 6 章菜单 3×2 grid 在文件末尾） |
| 贴图/粒子/音频（全程序化，无素材文件） | `src/render/textures.js`、`particles.js`、`src/game/audio.js` |
| 测试与验收脚本 | `tests/*.test.mjs`、`scripts/e2e-*.mjs`、`scripts/polish-audit.mjs`、`scripts/_fp-aim.mjs`、`scripts/level-preview.mjs` |

## 3. 不能破坏的约定（都有自动断言）

- **关卡不变量**（`tests/levels.test.mjs`）：6 关、id/index 唯一；每人 3 宝石 + 2 出口；出生点/出口/宝石落在静态支撑上且不被克制液体覆盖；pads 四角不悬空且引用的平台存在；`gate` 需 `w>2, d>0.3, h≥2.0`；`shortHint ≤ 24 汉字`、`shortHint + hint ≤ 110 字`；`decor ≤ 14` 件、`light:true ≤ 2`、`guardian ≤ 2`、`pillar.h ≤ 2.6`；第 4 章无 `runeRing`、第 5 章 ≤1 且与常驻盘同心、第 6 章 ≤2；第 4–6 章 `spawns.water.y === 0`、`z=water.z` 时 `x∈[2.4,4.8]` 连续为 y0 地面且无 hazard、`cameraCenter=(0,0.75,-0.5)`（菜单 3D 预览站位）；难度阶梯非递减。
- **第一人称只联机生效**：本地同屏永远第三人称（`loadLevel` 重置 `fp.active=false`）；`mode==='play'` 时 FP 垂直 FOV=60、眼高 1.000、俯仰 ±85°、`roll≡0`，过关 0.45s 交还第三人称（FOV 回 38）。
- **协议向后兼容**：`input` 的 `ax/az` 为可选字段（1/64 量化、白名单）；缺席时旧布尔行为逐位不变（`tests/fp.test.mjs`、`tests/server.test.mjs`）；`started.caps.vec=1` 缺失时客户端回退第三人称并提示。
- **每关都要零死亡可解**：`tests/playthrough.test.mjs` 六关脚本机器人（`tests/bot.mjs`）；联机机器人视角对齐见 `scripts/_fp-aim.mjs`（45° 整数倍再走世界轴键位）。
- **800×600 菜单**：6 章 3×2 grid、不滚动、角色不被菜单遮挡（`npm run audit`；紧凑断点在 `style.css` 末尾）。
- **性能预算**：第一人称相机更新 p95 ≤ 0.30ms、零每帧分配（`__emberfrost.getPerf()`）；不得靠降低 DPR/画质档换帧率。

## 4. 推荐阅读顺序（给 AI 的上下文）

1. `README.md` —— 总览、操作、联机部署、测试命令、已知边界。
2. `docs/实现说明-第一人称-v1.md` —— 当前版本实现细节与实测数据（最重要）。
3. `docs/第一人称玩法与关卡扩展设计-v1.md` —— 第 4–6 章坐标级设计、协作链、难度口径、HUD 标签、降级方案。
4. 各域规格：`docs/第一人称联机技术方案-v1.md`（相机/协议/指针锁定/6 章/风险）、`docs/第一人称镜头手感规格-v1.md`（`FP` 数值表）、`docs/第一人称界面与关卡视觉规格-v1.md`（DOM id、主题色、decor 误读规则、菜单布局）、`docs/第一人称特效方向包-v1.md`、`docs/第一人称音频结论-v1.md`、`docs/QA基线-第一人称联机-v1.md`。
5. 历史轮次：`docs/关卡打磨-v1.md`（前 3 关 + 9 种装饰 + **角色建模替换接口 §8**）、`docs/实现说明-v1.md`、`docs/视觉基调-v1.md`、`docs/打磨清单-v1.md` 等。
6. `docs/*对齐单*.md`：每一轮的范围、假设与复算口径。

> 规格写的是「应该怎样」，代码是「实际怎样」；二者不一致时以代码 + 测试为准，并在改完后同步文档。

## 5. 常见坑（都踩过）

1. **重启服务器**：见 §1 铁律。
2. **联机机器人不要在空中做速度匹配刹车**：快照约 60ms 才更新一次，空中刹车修正会把角色带出石台；`scripts/e2e-online-play.mjs` 的 `moveTo` 在空中按位置误差按住方向。
3. **无头指针锁定可行**：真实 `page.click` 命中 `#fp-lock-layer` 后 `#canvas-host` 获得 `pointerLockElement`；`page.mouse.move` 产生可信 `movementX/Y`。Esc 解锁后 Chrome 约 1s 内可能拒绝重锁（代码有 250ms 守卫窗 + 提示 B 态文案）。
4. **俯仰 ±85° 自动化**：真实鼠标单次行程受视口高度限制（约 0.85rad），用同一 `mousemove` 处理器循环派发 `movementY` 测限位（见 `scripts/e2e-fp.mjs`）；方向/增量仍用真实鼠标单独验证。
5. **800×600 菜单审计**：改章节按钮/字号/间距后跑 `npm run audit`（`AUDIT_ONLY=layout` 只跑布局段）；`.hero` 底边必须低于冰女孩投影包络顶（当前 351.1 < 362.7）。
6. **`dist/`、`node_modules/`、大多数 `shots/`、`scripts/qa/logs/`、`.workbuddy/` 不入库**（见 `.gitignore`）；只保留 README/交付用到的少量预览图。

## 6. 扩展指引

- **加第 7 章**：`levels.js` 追加 `makeLevel`（`index` 顺序）→ `hudState.js` 的 `PAD_INFO` + `FIRST_ACTIONS` → `index.html` 章节 pill（+ 副文案 ≤10 字）→ `main.js` 数字键/硬编码的章数（搜索 `LEVELS.length` 与 `6`）→ `tests/levels.test.mjs` 参数与约定 → `tests/playthrough.test.mjs` 加机器人 → 跑 `npm test`、四套 e2e、`audit`、`level-preview` → 更新 README/文档。
- **加新机关/新平台 kind**：`levels.js` 的 `a/b` + `Simulation.updatePlatforms`（必要时 `updatePlayer`/`evaluatePads`）→ 渲染器按 `def.kind` 生成外观/待升轮廓 → `hudState.PAD_INFO` → 测试。
- **替换正式角色建模**：见 `docs/关卡打磨-v1.md` §8 —— 只动 `src/render/characters.js` 的 `createCharacter(kind)`（返回 `{root, rig, ...}` + `updateCharacter/resetCharacterPose/characterEvent/disposeCharacter` 契约）；模型正面朝 `+Z`、脚底 `y=0`、身高 1.4–1.6 世界单位、GLB 异步加载时用现有程序化模型兜底；碰撞与联机完全不受影响。
- **部署联机**：`npm run build && npm start`；局域网直接访问 `http://<主机IP>:8787`；公网用 Caddy/Nginx 反代 HTTPS + `/ws`（见 README §4.3）。

## 7. 已验证基线（2026-12-19）

- `npm test` **48/48**；`e2e:local` / `e2e:online` / `e2e:online:play` / `e2e:fp`（64 条 ok）全 PASS、0 控制台错误；`npm run audit` PASS；`level-preview` errors 0。
- 性能：第一人称相机 mean 0.044ms / p95 0.10ms，队友投影 p95 0.20ms；`vfxTier:'B'`、`dprLevel:1`。
- 未做/未人工验证：真实两台电脑的手感与听感、Firefox/Safari 指针锁定、触屏、灵敏度设置 UI、观战/断线重连、队友视线朝向同步、正式角色建模替换。
