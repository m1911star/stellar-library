# Stellar Library · 星际图书馆

一个使用 Vite、Three.js 和原生 DOM 构建的程序化 3D 图书馆。可切换视角或操纵程序化角色在地面层自由漫游，与六位自主行走的访客和六件典藏相遇；支持真实中文 PDF 的稳定镜头 3D 翻页、单/双页、跳页、高清缩放、鼠标/触屏拖页，并提供两首授权清晰、按需播放的钢琴背景音乐。

## 当前状态

| 能力 | 状态 |
| --- | --- |
| 图书馆场景、实例化背景藏书、四个预设视角 | 已实现 |
| 目录与场景拾取、典藏详情、相机交互 | 已实现 |
| 场景暂停、光照切换、响应式布局、基础键盘操作 | 已实现 |
| 真实 PDF 阅读与拟真翻页 | 核心五阶段完成：单/双页、稳定镜头翻页、装帧/拖动、缩放平移、有界缓存与错误恢复 |
| TypeScript 与独立类型检查 | 全部应用源码为 strict TS，`npm run typecheck` 覆盖所有模块；仅构建脚本保留 `.mjs` |
| 授权清晰的钢琴背景音乐 | 已实现：两首原始 CC BY 4.0 钢琴录音、单实例播放器、偏好/后台/失败处理 |
| 可移动、可交互的小人角色 | 已实现：第三人称自由移动、六位 NPC、地面/展台边界、近距离典藏交互及移动触控 |
| 本机个人书库 | 已实现：分页书目、中文子串检索、集合筛选，任意已入库 PDF 不依赖展台即可阅读 |

背景实例书的数量不代表可阅读 PDF 的数量；六件典藏的当前文字属于原创虚构展陈介绍，不是已经接入的真实书籍正文。

## 文档导航

- [核心产品与内容规范](docs/CORE.md)：内容范围、书目与 PDF 绑定、资源许可、阅读交互和验收标准。
- [实施计划](PLAN.md)：阅读五阶段、音乐与角色漫游阶段，以及 TS、视觉和资源约束。
- 本文说明**当前代码**如何安装、运行和验证；计划中的命令或目录不冒充已存在的功能。

真实 PDF 阅读五阶段、钢琴背景音乐，以及用户随后启动的**角色/NPC 自由漫游阶段均已交付**。阶段记录、提交清单与证据见 [交付日志](docs/DELIVERY.md)。

## 环境与安装

- Node.js `>=24.0.0` 与 npm；本机服务使用 Node 原生 TypeScript 和 SQLite，实际验证为 Node.js 24.14.1。
- 支持 WebGL 2 的现代浏览器，建议启用硬件加速。
- Python 3、Python Playwright 1.60.0 和对应 Chromium **只在运行浏览器测试时需要**（见 `tests/requirements.txt`）。
- 个人书库使用本机 Node 服务、SQLite 和磁盘文件；无需外部数据库、云存储或账号。静态预览仅保留展陈与示例阅读，不包含个人书库 API。

```sh
npm ci
npm run dev
```

访问 `http://127.0.0.1:4178`。本机服务只监听回环地址；端口占用时退出，不会自动换端口。可用 `PORT` 指定另一个端口。

当前锁定版本：`three@0.180.0`、`postprocessing@6.39.4`、`vite@8.3.0`、`pdfjs-dist@6.3.289`、`typescript@7.0.2`、`@types/three@0.180.0`，以锁文件为准。开发/构建会从锁定的 PDF.js 包复制同源 CMap、字体和 WASM 支持文件。

## 本机书库运行与存储

生产运行使用 `npm run build && npm start`；`npm run preview` 是没有书库 API 的纯静态预览。开发运行 `npm run dev`，API 与 Vite 页面使用同一端口。

书目、文档版本与导入任务持久化到 `~/.stellar-library/library.sqlite`；原件按 SHA-256 放在 `objects/`，封面和按页提取的文字放在 `derived/`，未完成或失败任务的原件在 `incoming/`。内容不写入 Git、`public/` 或 `dist/`。更改存储位置可设置绝对路径，例如 `STELLAR_DATA_DIR="$HOME/Documents/StellarLibrary" npm start`。

新 PDF 默认草稿；上架仅表示在个人阅读目录中显示，不提供公开分享。原件保持不变，成功的新版本才切换当前版本；坏文件、新版本处理失败与重复文件各有独立任务结果。元数据搜索支持中文子串、集合过滤和分页，不是 OCR 或正文全文检索。

本机 HTTP API 拒绝外部 Host/Origin，写操作需要本次服务会话令牌；这不等于抵御其他本机进程，也不提供磁盘加密。Node 24 的 `node:sqlite` 会输出实验性 API 提示，未屏蔽该提示。后端回归运行 `npm run test:library`。


## 当前操作

| 操作 | 效果 |
| --- | --- |
| 拖动场景 / 滚轮 | 旋转相机 / 缩放 |
| 点击目录项或可拾取典藏 | 打开同一书目对应的详情与近观视角 |
| 右上角“我的书库”（小屏为书本图标） | 打开已上架的个人藏书，检索/筛选后直接阅读；关闭恢复原相机与焦点 |
| 视角按钮 / `1`–`4` | 全馆总览、星核中庭、空中书廊、穹顶俯瞰 |
| `Home` | 返回全馆总览 |
| `Space` / 暂停按钮 | 切换场景环境动画 |
| `Escape` | 按当前层级关闭音乐面板、书库面板、典藏详情，或退出角色漫游 |
| 光照按钮 | 在星夜与暖光之间切换 |
| 右上角“收起侧栏 / 展开侧栏” | 收起或显示介绍与目录，场景随之使用可用宽度 |
| 全屏按钮 | 进入时自动收起侧栏，仍可手动展开；退出时恢复进入前的侧栏状态 |
| “♪ 声景”（阅读时也可用） | 打开背景音乐面板；播放/暂停、静音、音量和曲目选择彼此独立于场景暂停 |
| 右侧“漫游” | 进入/退出第三人称地面层漫游；退出时恢复进入前的预设视角 |
| 漫游中的 `WASD` / 方向键 | 相对镜头移动角色；拖动画面环绕，滚轮缩放 |
| “光梯” / `PageUp`、`PageDown` | 在中庭、阅读平台、七层书廊、三座连接桥和观景环之间切换 |
| 漫游中的 `E` / “查看附近典藏” | 距离展台足够近时打开其稳定书目详情；手机使用方向控制盘 |

相机和视角快捷键在场景画布或页面主体获得焦点时生效，不替代表单控件的键盘行为。全屏能力取决于浏览器支持。系统启用 reduced-motion 时，场景默认暂停。

### 角色与 NPC 自由漫游

点按右侧 **“漫游”** 后，镜头立即进入第三人称构图。玩家使用 `WASD` 或方向键移动，仍可用既有 OrbitControls 拖拽环绕和滚轮缩放；移动端显示四向触控盘。HUD 的“光梯”或 `PageUp` / `PageDown` 可抵达 **地面中庭、阅读平台、七层书廊、三座连接桥和四层观景环**。每个区域使用场景实际高度和保守边界：地面角色避开六座展台，上层书廊受真实弧段约束，连接桥受桥面宽度约束。返回某区域会恢复在那里最后的位置。

靠近地面展台会出现明确提示，按 `E` 或点按即可复用原有详情与 PDF 阅读入口。角色朝向直接使用**约束后的真实位移方向**，不会因导航计算复用临时向量而倒走或侧滑。场景中另有六位程序化低多边形访客，自主选择地面目标、行走、停留和受阻重选；环境暂停或 reduced-motion 默认暂停时 NPC 停住，玩家主动移动仍可用。

进入详情或 PDF 阅读会清空移动输入并交出相机/键盘，关闭后回到原角色位置；切换预设视角或退出漫游则结束角色控制。角色、衣装、动作与导航均由项目内 Three.js 基础几何实时生成，**没有下载模型、动画或新增运行时依赖**。光梯是区域切换而非连续电梯模拟；当前不包含楼梯攀爬、跳跃/重力、镜头碰撞、刚体推动、NPC 对话或多人联机，角色与 NPC 彼此为非阻挡访客。

### 钢琴背景音乐

右上角 **“♪ 声景”** 打开播放器；阅读时同一入口保留在阅读标题栏。初次访问只显示曲目信息，**不会调用播放、不会下载音频**；必须点按“播放”。播放器始终复用一个原生 `HTMLAudioElement`：可暂停/静音、调整音量、从两首曲目中切换，最后一首结束后回到第一首顺序循环，不会叠音。静音和音量保存在浏览器本地；曲目与播放状态不自动恢复，刷新不会自行出声。

页面进入后台时，只有原先正在播放的音乐会暂停并在回到前台后尝试恢复；用户主动暂停的音乐不会恢复。浏览器拒绝播放或音频加载失败时，面板给出可重试提示，图书馆和 PDF 阅读继续可用。

曲库为 Kevin MacLeod 的原始钢琴录音 **“Meditation Impromptu 01”**（ISRC USUAN1100163，3:32）和 **“Meditation Impromptu 02”**（ISRC USUAN1100162，4:09），均从 Incompetech 下载，原 MP3 字节未转码或剪辑，依据 CC BY 4.0 分发：

> “Meditation Impromptu 01” / “Meditation Impromptu 02” Kevin MacLeod (incompetech.com)<br>
> Licensed under Creative Commons: By Attribution 4.0 License<br>
> http://creativecommons.org/licenses/by/4.0/

[作品、具体录音、哈希、来源与本地许可全文](public/music/RIGHTS.md)。

### 真实 PDF 阅读

在目录选择 **来自地球的信（A-002）→ 开始阅读 PDF**，打开独立文档《我喜欢看书》。桌面从 `[空白,1]` 双页开始，窄屏自动单页；支持前后翻页、阅读区域左右键、整数跳页、版面切换和 150%/200% 高清缩放。向左拖动翻下一页、向右返回，向起点拖回可取消；多指、指针取消、失焦或视口变化不会误提交。放大后拖动改为平移，也可用水平/垂直位置滑块浏览其余内容。Escape 或关闭以短程合书过渡返回详情与触发焦点；新视角/换书可立即中断。其余五件展品明确显示无内容。

页面为真实 PDF 的 3D 纹理，不能直接选择文字；请用原始 PDF 入口进入标准阅读工具。尺寸/旋转按原文件保持比例。404、损坏、密码保护和超安全尺寸有错误说明、重试和关闭；不提供密码解密或上传入口。普通模式以分段纸面弯曲/旋转翻页，结束后更新页码；**翻页和持页时阅读镜头保持固定**，仅约束纸张的深度，不再让整本书退远。双页为合页翻动，单页为聚焦翻片。翻页中不排队叠加指令，仍可随时关闭。系统 reduced-motion 下直接切到正确终态，跳页/换版面不播放多页连翻。

[PDF 来源与权利记录](public/books/zh-0087_read.rights.md)：Letta Machoga 著，Wiehan de Jager 绘，dohliam 中文翻译；Storybooks Canada / African Storybook；CC BY 3.0；10 页原文件未修改。

## 构建与预览

```sh
npm run build
npm run preview
```

构建输出为 `dist/`，可以部署到静态文件服务。请通过 HTTP 服务访问，不要直接双击 `index.html`。当前运行时不请求远程字体、纹理、模型或业务 API；这不等于已经具备 Service Worker 离线缓存。

已通过真实 `/archive/` 子路径构建和 HTTP 检查，含 PDF、模块 worker、标准字体、中文 CMap、WASM、许可与字体源码。示例：

```sh
npm run build -- --base=/archive/
npm run preview -- --base=/archive/
# http://127.0.0.1:4178/archive/
```

生产静态服务应把 `dist/` 内容挂载到相同 base；不要删除 `books/`、`pdfjs/`、`music/` 或 `vendor/`。默认 `npm run build` 可恢复根路径构建。测试会另建 `captures/checks/subpath-site/archive/`，不覆盖默认 `dist/`。

[第三方组件许可与字体源码](public/vendor/README.md)随站点分发：PDF.js 附带 Liberation Sans **1.07.4 / GPLv2 + 字体例外**，不是新版 OFL；已同时提供原版 SFD 和实际 PDF.js 字体变体的完整可编辑 TTX。普通安装/构建不需要 FontForge 或 fontTools。

## 浏览器检查

测试脚本为 `tests/check_scene.py`，使用 Python Playwright，不依赖额外测试框架。

首次运行时，在 Python 虚拟环境中安装依赖。以下为 macOS/Linux 示例，虚拟环境放在仓库外，避免提交生成文件：

```sh
python3 -m venv "$HOME/.venvs/stellar-library"
source "$HOME/.venvs/stellar-library/bin/activate"
python3 -m pip install -r tests/requirements.txt
python3 -m playwright install chromium
```

Linux 如缺少 Chromium 系统库，需按 Playwright 的提示补齐系统依赖。之后在同一已激活的环境中运行：

```sh
npm run typecheck && npm run build && npm test
```

- 必须先构建：脚本检查的是 `dist/`，不是源码或开发服务器；旧 `dist/` 不能证明新代码通过。
- 脚本会启动并关闭自己的本地临时端口服务，不要求同时运行 `npm run dev`。
- 截图与结果写入 `captures/checks/`，该目录已忽略；实际结果以本次输出为准。
- 最终 **315 项**检查覆盖既有场景/PDF/音乐，以及玩家边界与相机跟随、近距离稳定 ID 交互、六位 NPC 的移动/暂停/展台避让、视角恢复、阅读输入交接、几何复用、原生模拟触控和四个视角的每帧 draw call 上限；检查数量不是目视与权利核验的替代品。
- 静态装饰按材质合批、角色共享实例化绘制后，全馆总览每帧约 **103 次** WebGL draw call（含后处理，合批前约 832 次），测试上限为 140。这项统计来自测试页注入的计数，不是 GPU 帧时间或设备性能承诺。
- 已分别检查普通动画与 reduced-motion、四视角/漫游状态恢复、角色键盘与触控移动、进入/退出中断、鼠标与原生 Chromium 模拟触摸（含 touchCancel/多指）、回拖取消、缩放平移及横竖版面位置。检查视口包括 390×844、320×568、844×390，触屏 DPR 2；**这不是物理手机或低端设备性能认证**。
- 阅读视口按工具栏实测高度留白；主要触控按钮至少 44 CSS px。横向 PDF 在小屏适合页面时字仍可能较小，请选择 150%/200% 并拖动平移。署名可在同源“许可/署名”入口完整查看。
- C01–C10、12 轮混合阅读开关、真实 worker 退出、固定翻页镜头、全屏侧栏和音乐均已有证据；`/archive/` 下也真实播放音频并逐字节核对 PDF、worker、字体、WASM、音频、许可和源码。
- headless Chromium 的所有标签都报告可见，因此场景、翻页和音乐的后台分支使用明确标注的 `document.hidden`/visibilitychange 模拟，另检查原生 freeze/active 生命周期；不声称完成了 OS/物理设备后台驻留测试。
- 本次本地观测（含 Playwright 操作等待及普通动画）：冷开约 0.81 秒、后续打开中位约 0.81 秒、翻页中位约 0.81 秒；不是设备性能承诺。最终初始 JS/CSS 资源共 722,797 bytes（此 HTTP 服务未 gzip，不含 HTML），没有 PDF、reader、worker 或音频预载。
- 测试专用 PDF 保存在 `tests/fixtures/`，是本项目生成的原始测试文字/几何，不随产品发布，也不是实际中文样本的替代品；正常运行测试不需要 ReportLab。
- 页面缓存同时受 6 个非空槽位和 48 MiB 基础 RGBA 数据约束（含进行中的栅格分配），每页最多 2,097,152 pixels / 8 MiB、无 mipmap。该统计不是总 GPU 显存；PDF 内部数据和驱动分配另计。
- `npm run typecheck` 独立执行 `tsc --noEmit`，Vite 构建成功不能替代类型检查。

## 文件职责

| 文件 | 职责 |
| --- | --- |
| `index.html` / `style.css` | DOM 界面、布局与视觉样式 |
| `main.ts` | 启动与状态编排：视角、典藏详情、阅读入口、键盘分发、生命周期与每帧调度 |
| `walk-mode.ts` | 角色漫游的输入、HUD、光梯切换与第三人称相机跟随 |
| `picking.ts` | 场景拾取与悬停提示，排除被楼板/书架遮挡的典藏 |
| `music-player.ts` | 单实例背景音乐播放器、偏好与后台暂停 |
| `layout-controls.ts` | 侧栏收展与全屏（进入全屏收起侧栏，退出恢复） |
| `render-loop.ts` / `dom.ts` | 按需渲染调度器 / 类型化 DOM 查找、屏幕阅读器播报与视角标题 |
| `scene.ts` / `exhibits.ts` | 程序化场景与模型 / 六件虚构展品的唯一数据源 |
| `rigs/camera-orbit-follow.ts` | OrbitControls、可取消聚焦与阅读前阻尼收敛 |
| `rigs/post-stack.ts` | 后处理、色调映射与相应资源管理 |
| `rigs/static-merge.ts` | 首帧前把静态网格/线条按材质合并为单次绘制，保留动画、拾取和遮挡角色 |
| `viewer-contract.ts` | 既有场景就绪/视角接口、Window 类型声明、只读相机/渲染资源诊断 |
| `reader.ts` / `pdf-pages.ts` | 阅读状态与 3D 页面 / 本地 PDF.js 加载、栅格化及取消 |
| `library-panel.ts` / `library-client.ts` | 按需加载的个人阅读目录 / 类型化本机 API 与文件上传 |
| `characters.ts` | 程序化玩家/NPC 造型、步态、地面层约束、展台避让与漫游目标 |
| `public/music/` | 两首原始 MP3、作品/录音权利记录、来源证据和 CC BY 4.0 全文 |
| `scripts/copy-pdf-assets.mjs` | 清理并从锁定依赖准备同源 PDF.js 支持资源，不删除书库或 vendor 源码 |
| `scripts/package-font-sources.py` | 维护者可选：生成并验证实际字体变体的可编辑源码包 |
| `tests/check_scene.py` | 当前浏览器回归检查 |
| `docs/CORE.md` / `PLAN.md` | 内容与交互契约 / 实施次序和工程约束 |

## 修改时保留的约束

- 新交互、异步加载完成和相机变化必须唤醒现有 `invalidate()`；不另开永久空转的渲染循环。
- 保留 `window.__sceneReady` 和 `window.__viewer` 的名称及行为；新功能通过用户可观察的状态测试，不另建调试全局对象。
- 同一物体或相机只有一个有效控制者；角色移动、OrbitControls、典藏近观和 PDF 阅读按状态交接，不能同时争抢输入。
- 暂停偏好、光照选择、焦点和 reduced-motion 行为不能被新功能悄悄重置。
- 重复的静态装饰使用 `batch()` 实例化，或交给 `scene.ts` 末尾的 `mergeStatic()` 合批；会动画、可拾取或需单独切换的物体放进它的 `keep`。不要让每件小装饰各占一次 draw call。
- 新增 PDF、音乐或模型前核验具体资源的使用与分发许可；公开可访问不等于可自由转载。资源记录与接入要求见 [核心规范](docs/CORE.md)。
