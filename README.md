# Stellar Library · 星际图书馆

一个使用 Vite、Three.js 和原生 DOM 构建的程序化 3D 图书馆。可以探索七层回廊、切换视角、选择六件虚构典藏；已可在 3D 书页上阅读真实中文 PDF，支持稳定镜头的正反页翻动、单/双页、页码跳转、高清缩放、鼠标/触屏拖页和响应式阅读；并已交付两首授权清晰、按需播放的钢琴背景音乐。

## 当前状态

| 能力 | 状态 |
| --- | --- |
| 图书馆场景、实例化背景藏书、四个预设视角 | 已实现 |
| 目录与场景拾取、典藏详情、相机交互 | 已实现 |
| 场景暂停、光照切换、响应式布局、基础键盘操作 | 已实现 |
| 真实 PDF 阅读与拟真翻页 | 核心五阶段完成：单/双页、稳定镜头翻页、装帧/拖动、缩放平移、有界缓存与错误恢复 |
| 渐进式 TypeScript 迁移与独立类型检查 | 新阅读模块为 TS，`npm run typecheck` 已可用；旧 JS 共存 |
| 授权清晰的钢琴背景音乐 | 已实现：两首原始 CC BY 4.0 钢琴录音、单实例播放器、偏好/后台/失败处理 |
| 可移动、可交互的小人角色 | 最后阶段，尚未实现 |

背景实例书的数量不代表可阅读 PDF 的数量；六件典藏的当前文字属于原创虚构展陈介绍，不是已经接入的真实书籍正文。

## 文档导航

- [核心产品与内容规范](docs/CORE.md)：内容范围、书目与 PDF 绑定、资源许可、阅读交互和验收标准。
- [实施计划](PLAN.md)：五阶段核心交付、TS 策略、视觉方向、资源预算，以及音乐和最后的角色系统。
- 本文说明**当前代码**如何安装、运行和验证；计划中的命令或目录不冒充已存在的功能。

本次目标的 **真实 PDF 阅读五阶段与钢琴背景音乐均已交付**。角色系统仅保留后续路线，不在本次目标内。阶段记录、提交清单与证据见 [交付日志](docs/DELIVERY.md)。

## 环境与安装

- Node.js `>=22.13.0`（同时满足锁定 PDF.js 与 Vite 的要求），以及 npm；实际验证为 Node.js 24.14.1。
- 支持 WebGL 2 的现代浏览器，建议启用硬件加速。
- Python 3、Python Playwright 1.60.0 和对应 Chromium **只在运行浏览器测试时需要**（见 `tests/requirements.txt`）。
- 当前为纯前端静态项目，不需要数据库、账号系统或业务后端。

```sh
npm ci
npm run dev
```

访问 `http://127.0.0.1:4178`。开发与预览脚本都使用严格端口；端口被占用时会退出，不会自动换端口。

当前锁定版本：`three@0.180.0`、`postprocessing@6.39.4`、`vite@8.3.0`、`pdfjs-dist@6.3.289`、`typescript@7.0.2`、`@types/three@0.180.0`，以锁文件为准。开发/构建会从锁定的 PDF.js 包复制同源 CMap、字体和 WASM 支持文件。

## 当前操作

| 操作 | 效果 |
| --- | --- |
| 拖动场景 / 滚轮 | 旋转相机 / 缩放 |
| 点击目录项或可拾取典藏 | 打开同一书目对应的详情与近观视角 |
| 视角按钮 / `1`–`4` | 全馆总览、星核中庭、空中书廊、穹顶俯瞰 |
| `Home` | 返回全馆总览 |
| `Space` / 暂停按钮 | 切换场景环境动画 |
| `Escape` | 关闭典藏详情 |
| 光照按钮 | 在星夜与暖光之间切换 |
| 右上角“收起侧栏 / 展开侧栏” | 收起或显示介绍与目录，场景随之使用可用宽度 |
| 全屏按钮 | 进入时自动收起侧栏，仍可手动展开；退出时恢复进入前的侧栏状态 |
| “♪ 声景”（阅读时也可用） | 打开背景音乐面板；播放/暂停、静音、音量和曲目选择彼此独立于场景暂停 |

相机和视角快捷键在场景画布或页面主体获得焦点时生效，不替代表单控件的键盘行为。全屏能力取决于浏览器支持。系统启用 reduced-motion 时，场景默认暂停。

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
- 最终 **273 项**检查覆盖场景、目录/拾取、相机、光照、暂停、桌面/移动布局、完整 PDF 回归，以及音乐的按需播放、单实例切歌/循环、静音/音量偏好、阅读独立性、后台状态、拒播、404 重试和许可哈希；检查数量不是目视与权利核验的替代品。
- 已分别检查普通动画与 reduced-motion、四视角状态恢复、进入/退出中断、鼠标与原生 Chromium 模拟触摸（含 touchCancel/多指）、回拖取消、缩放平移及横竖版面位置。检查视口包括 390×844、320×568、844×390，触屏 DPR 2；**这不是物理手机或低端设备性能认证**。
- 阅读视口按工具栏实测高度留白；主要触控按钮至少 44 CSS px。横向 PDF 在小屏适合页面时字仍可能较小，请选择 150%/200% 并拖动平移。署名可在同源“许可/署名”入口完整查看。
- C01–C10、12 轮混合阅读开关、真实 worker 退出、固定翻页镜头、全屏侧栏和音乐均已有证据；`/archive/` 下也真实播放音频并逐字节核对 PDF、worker、字体、WASM、音频、许可和源码。
- headless Chromium 的所有标签都报告可见，因此场景、翻页和音乐的后台分支使用明确标注的 `document.hidden`/visibilitychange 模拟，另检查原生 freeze/active 生命周期；不声称完成了 OS/物理设备后台驻留测试。
- 本次本地观测（含 Playwright 操作等待及普通动画）：冷开约 0.81 秒、后续打开中位约 0.80 秒、翻页中位约 0.80 秒；不是设备性能承诺。最终初始 JS/CSS 资源共 705,894 bytes（此 HTTP 服务未 gzip，不含 HTML），没有 PDF、reader、worker 或音频预载。
- 测试专用 PDF 保存在 `tests/fixtures/`，是本项目生成的原始测试文字/几何，不随产品发布，也不是实际中文样本的替代品；正常运行测试不需要 ReportLab。
- 页面缓存同时受 6 个非空槽位和 48 MiB 基础 RGBA 数据约束（含进行中的栅格分配），每页最多 2,097,152 pixels / 8 MiB、无 mipmap。该统计不是总 GPU 显存；PDF 内部数据和驱动分配另计。
- `npm run typecheck` 独立执行 `tsc --noEmit`，Vite 构建成功不能替代类型检查。

## 文件职责

| 文件 | 职责 |
| --- | --- |
| `index.html` / `style.css` | DOM 界面、布局与视觉样式 |
| `main.js` | UI 事件、场景拾取、相机接入、生命周期与按需渲染调度 |
| `scene.js` | 程序化场景、六件典藏数据与模型、场景动画、资源释放 |
| `rigs/camera-orbit-follow.ts` | OrbitControls、可取消聚焦与阅读前阻尼收敛 |
| `rigs/post-stack.js` | 后处理、色调映射与相应资源管理 |
| `viewer-contract.ts` | 既有场景就绪/视角接口、Window 类型声明、只读相机/渲染资源诊断 |
| `reader.ts` / `pdf-pages.ts` | 阅读状态与 3D 页面 / 本地 PDF.js 加载、栅格化及取消 |
| `public/music/` | 两首原始 MP3、作品/录音权利记录、来源证据和 CC BY 4.0 全文 |
| `scripts/copy-pdf-assets.mjs` | 清理并从锁定依赖准备同源 PDF.js 支持资源，不删除书库或 vendor 源码 |
| `scripts/package-font-sources.py` | 维护者可选：生成并验证实际字体变体的可编辑源码包 |
| `tests/check_scene.py` | 当前浏览器回归检查 |
| `docs/CORE.md` / `PLAN.md` | 内容与交互契约 / 实施次序和工程约束 |

## 修改时保留的约束

- 新交互、异步加载完成和相机变化必须唤醒现有 `invalidate()`；不另开永久空转的渲染循环。
- 保留 `window.__sceneReady` 和 `window.__viewer` 的名称及行为；新功能通过用户可观察的状态测试，不另建调试全局对象。
- 同一物体或相机只有一个有效控制者；阅读和未来角色输入不能与 OrbitControls 同时争抢控制权。
- 暂停偏好、光照选择、焦点和 reduced-motion 行为不能被新功能悄悄重置。
- 新增 PDF、音乐或模型前核验具体资源的使用与分发许可；公开可访问不等于可自由转载。资源记录与接入要求见 [核心规范](docs/CORE.md)。
