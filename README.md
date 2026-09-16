# Stellar Library · 星际图书馆

一个使用 Vite、Three.js 和原生 DOM 构建的程序化 3D 图书馆。可以探索七层回廊、切换视角、选择六件虚构典藏；当前已完成真实中文 PDF → 3D 书页的可读性验证，完整阅读交互继续按阶段实施。

## 当前状态

| 能力 | 状态 |
| --- | --- |
| 图书馆场景、实例化背景藏书、四个预设视角 | 已实现 |
| 目录与场景拾取、典藏详情、相机交互 | 已实现 |
| 场景暂停、光照切换、响应式布局、基础键盘操作 | 已实现 |
| 真实 PDF 阅读与拟真翻页 | 阶段 1：真实单页预览和高清重绘已实现；翻页待阶段 2–4 |
| 渐进式 TypeScript 迁移与独立类型检查 | 新阅读模块为 TS，`npm run typecheck` 已可用；旧 JS 共存 |
| 授权清晰的钢琴背景音乐 | 本次必交付阶段 6，当前尚未实现 |
| 可移动、可交互的小人角色 | 最后阶段，尚未实现 |

背景实例书的数量不代表可阅读 PDF 的数量；六件典藏的当前文字属于原创虚构展陈介绍，不是已经接入的真实书籍正文。

## 文档导航

- [核心产品与内容规范](docs/CORE.md)：内容范围、书目与 PDF 绑定、资源许可、阅读交互和验收标准。
- [实施计划](PLAN.md)：五阶段核心交付、TS 策略、视觉方向、资源预算，以及音乐和最后的角色系统。
- 本文说明**当前代码**如何安装、运行和验证；计划中的命令或目录不冒充已存在的功能。

当前顺序：**真实 PDF 阅读五阶段 → 钢琴背景音乐（本次必交付）**。角色系统仅保留后续路线，不在本次目标内。阶段记录与证据见 [交付日志](docs/DELIVERY.md)。

## 环境与安装

- Node.js `>=22.13.0`（同时满足锁定 PDF.js 与 Vite 的要求），以及 npm。
- 支持 WebGL 2 的现代浏览器，建议启用硬件加速。
- Python 3、Python Playwright 和 Chromium **只在运行浏览器测试时需要**。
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

相机和视角快捷键在场景画布或页面主体获得焦点时生效，不替代表单控件的键盘行为。全屏能力取决于浏览器支持。系统启用 reduced-motion 时，场景默认暂停。

### 真实 PDF 预览（阶段 1）

在目录选择 **来自地球的信（A-002）→ 预览真实 PDF**，显示独立文档《我喜欢看书》第 6 页。可以放大 150%、恢复适合页面、打开原始 PDF 或关闭；其余五件展品明确显示无内容。当前固定页预览是可读性原型，不冒充完整阅读器。

[PDF 来源与权利记录](public/books/zh-0087_read.rights.md)：Letta Machoga 著，Wiehan de Jager 绘，dohliam 中文翻译；Storybooks Canada / African Storybook；CC BY 3.0；10 页原文件未修改。

## 构建与预览

```sh
npm run build
npm run preview
```

构建输出为 `dist/`，可以部署到静态文件服务。请通过 HTTP 服务访问，不要直接双击 `index.html`。当前运行时不请求远程字体、纹理、模型或业务 API；这不等于已经具备 Service Worker 离线缓存。

若部署到子路径，实施时需一起验证 Vite base、静态资源路径和后续 PDF/worker 的地址，不能只以本地首页能打开作为部署验收。

## 浏览器检查

测试脚本为 `tests/check_scene.py`，使用 Python Playwright，不依赖额外测试框架。

首次运行时，在 Python 虚拟环境中安装依赖。以下为 macOS/Linux 示例，虚拟环境放在仓库外，避免提交生成文件：

```sh
python3 -m venv "$HOME/.venvs/stellar-library"
source "$HOME/.venvs/stellar-library/bin/activate"
python3 -m pip install playwright
python3 -m playwright install chromium
```

Linux 如缺少 Chromium 系统库，需按 Playwright 的提示补齐系统依赖。之后在同一已激活的环境中运行：

```sh
npm run typecheck && npm run build && npm test
```

- 必须先构建：脚本检查的是 `dist/`，不是源码或开发服务器；旧 `dist/` 不能证明新代码通过。
- 脚本会启动并关闭自己的本地临时端口服务，不要求同时运行 `npm run dev`。
- 截图与结果写入 `captures/checks/`，该目录已忽略；实际结果以本次输出为准。
- 当前检查覆盖场景、目录/拾取、相机、光照、暂停、桌面/移动布局，以及真实 PDF 的按需加载、预览、高清重绘、署名、关闭释放和焦点恢复。阶段 1 的 67 项检查通过；检查数量不是完整验收的替代品。
- 当前主要使用 reduced-motion 环境；普通翻页、手机阅读和音乐将在对应阶段补齐，不等同于真机或低端设备性能测试。
- `npm run typecheck` 独立执行 `tsc --noEmit`，Vite 构建成功不能替代类型检查。

## 文件职责

| 文件 | 职责 |
| --- | --- |
| `index.html` / `style.css` | DOM 界面、布局与视觉样式 |
| `main.js` | UI 事件、场景拾取、相机接入、生命周期与按需渲染调度 |
| `scene.js` | 程序化场景、六件典藏数据与模型、场景动画、资源释放 |
| `rigs/camera-orbit-follow.js` | OrbitControls 与相机聚焦过渡 |
| `rigs/post-stack.js` | 后处理、色调映射与相应资源管理 |
| `viewer-contract.js` | 自动化捕获使用的场景就绪与视角接口 |
| `reader.ts` / `pdf-pages.ts` | 阅读状态与 3D 页面 / 本地 PDF.js 加载、栅格化及取消 |
| `scripts/copy-pdf-assets.mjs` | 从锁定依赖准备同源 PDF.js 支持资源 |
| `tests/check_scene.py` | 当前浏览器回归检查 |
| `docs/CORE.md` / `PLAN.md` | 内容与交互契约 / 实施次序和工程约束 |

## 修改时保留的约束

- 新交互、异步加载完成和相机变化必须唤醒现有 `invalidate()`；不另开永久空转的渲染循环。
- 保留 `window.__sceneReady` 和 `window.__viewer` 的名称及行为；新功能通过用户可观察的状态测试，不另建调试全局对象。
- 同一物体或相机只有一个有效控制者；阅读和未来角色输入不能与 OrbitControls 同时争抢控制权。
- 暂停偏好、光照选择、焦点和 reduced-motion 行为不能被新功能悄悄重置。
- 新增 PDF、音乐或模型前核验具体资源的使用与分发许可；公开可访问不等于可自由转载。资源记录与接入要求见 [核心规范](docs/CORE.md)。
