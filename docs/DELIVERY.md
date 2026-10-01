# 分阶段交付记录

按本次目标执行：每阶段实现 → 真实验证 → 更新记录 → 完成说明 → 对应 Git commit，再进入下一阶段。截图是浏览器实际输出；模拟移动端不称为真机。`reader-engine-research.md` 是恢复目标时已存在的无关未跟踪文档，保留、不纳入阶段提交。

## 阶段 1 — TS 基线与真实 PDF 可读性

完成日期：2026-09-16。Commit message：`feat(reader): prove local Chinese PDF rendering on the shared 3D canvas`。

### 变更

- 新增严格的增量 TypeScript / 独立 `npm run typecheck`，保留现有 JS 与 Vite 架构。版本锁定见 `package-lock.json`。
- 从 Storybooks Canada 原样取得《我喜欢看书》中文单语 PDF，10 页，407,957 bytes；原作、插图、译文署名与整部作品的 CC BY 3.0 许可见实际第 10 页及[权利记录](../public/books/zh-0087_read.rights.md)。A-002 明确显示独立文档，不冒充虚构原著。
- `pdf-pages.ts` 负责本地 PDF.js、worker、栅格化和取消；`reader.ts` 创建一个简单 3D 平面，复用现有 renderer、相机与按需帧循环。使用不受灯光、雾、色调映射影响的纸面材质。
- 先提供第 6 页预览、高清放大、原文/来源入口、错误重试与关闭。未绑定展品显示无内容；阅读时停止环境推进但不更改暂停偏好，退出恢复触发焦点。

### 执行与结果

1. 恢复工作后先运行 `npm run build && npm test`：原有 **54 项通过**，20,881 册实际背景实例书，0 浏览器错误、0 外部运行时请求。[原基线日志](evidence/stage-1/baseline.txt)
2. 下载字节与 PDF 签名/哈希核验；实际解析和渲染原文件第 6、9、10 页（不是照网页顺序猜页码）。文件各页为横向 `792 × 612` points。一次临时检查误用新版已移除的 `PDFDocumentProxy.destroy()`，改用真实 `PDFDocumentLoadingTask.destroy()` 重跑成功；应用从一开始即使用后者。
3. `npm run typecheck && npm run build && npm test` 串行全部通过：**67 项**，macOS / Chromium **148.0.7778.96**，桌面 1440×900、1280×720，原有移动布局 390×844 模拟触屏；0 浏览器错误、0 远程运行时请求。[实际结果](evidence/stage-1/results.json) / [验证日志](evidence/stage-1/validation.txt)
4. 首轮新增检查抓到了异步导入期间禁用按钮造成的焦点丢失；改为保存显式触发元素，重跑通过。没有保留失败阶段声明。
5. 目视比较[原文第 6 页](evidence/stage-1/original-page-6.png)、[3D 预览](evidence/stage-1/pdf-proof.png)和[高清放大](evidence/stage-1/pdf-proof-zoom.png)：能读到“妈妈和奶奶正在忙。”，厨房红墙、蓝色书、人物方向与原文一致；没有镜像、变色或乱码。[原文许可页](evidence/stage-1/original-license-page.png)

### 初始资源观察与限制

- 当前仅一张非空页纹理：普通 `1000 × 773`，RGBA 3,092,000 bytes（2.95 MiB）；高清 `1801 × 1391`，10,020,764 bytes（9.56 MiB）。替换时旧/新基础像素合计最多约 **12.51 MiB**，低于计划 48 MiB；关闭后拥有的纹理数与字节都归零。关闭同时取消页面任务并销毁 PDF loading task/worker。
- 无 mipmap；上述数值**不是 GPU 显存总量**，未包含 Canvas 副本、PDF 内部数据、驱动分配和场景资源。阶段 2 再实现数量/像素双约束缓存与长文档测试。
- 首页不请求 PDF 或 worker；点击后才加载阅读模块、worker 和一份本地 PDF。支持资源从锁定依赖复制，运行时不依赖 CDN。
- 保留现有主包超过 500 kB 的构建提示；不为压告警盲目拆包。
- 这是固定第 6 页的可读性原型，不是完整阅读器。单双页、跳页、所有失败类型、长文档、翻页、拖动、普通动画及移动阅读仍是后续阶段待验证项；尚未加入音乐。正式 PDF 为初级儿童读物，不据此宣称已验证密集学术文字。

## 阶段 2 — 静态完整阅读与有界资源

完成日期：2026-09-16。Commit message：`feat(reader): add paginated PDF reading with bounded cancellable caching`。

### 变更

- 从首页 `[null,1]` 开始的双页、逐页单页、前后按钮/阅读区键盘、整数跳页、自动/显式版面；视口变化保留实际 PDF 锚点。末尾不会重复多出一跨页。
- 高清缩放依据投影尺寸、DPR 和缩放档请求栅格；位置滑块可以访问放大后视口外的内容。混合尺寸与 PDF Rotate 以等比例方式放入纸面，不把横页拉成长页。
- `PdfPages` 管理一个文档、一个串行渲染队列和 LRU：当前页固定，预取下一跨页；**最多 6 个非空槽位 / 48 MiB RGBA**，包括正在分配的 Canvas，单页最大 2,097,152 pixels。替换及预取都不能挤掉仍在显示的页面。
- 会话代次和队列代次使迟到结果失效；新文档等待旧文档清理，关闭取消排队/当前栅格、释放纹理与 Canvas 并销毁文档 loading task/worker。预取失败不打断当前页，请求该页时再给出错误。
- 404、损坏、密码保护、超尺寸均有说明、原文入口、关闭及重试。安全页面范围为单边 1–14400 points，比例不超过 12:1；不会为极端页面直接分配巨型 Canvas。
- 新增 8 份原创边界测试文件及可复现生成脚本，不放进 `public/`，不冒充正式内容，也未增加测试框架。

### 执行与结果

- `npm run typecheck && npm run build && npm test` 全部通过，**116 项**；浏览器仍为 macOS / Chromium 148.0.7778.96。0 应用/非预期浏览器错误、0 远程运行时请求；有 **1 条预期 404 控制台错误**，来自有意的 missing fixture，单独记录而非隐藏。[日志](evidence/stage-2/validation.txt) / [原始结果](evidence/stage-2/results.json)
- 1/5/6 页样本完整遍历单页与双页，正确终止；真实 10 页文档检查 0、11、小数和空值跳页，保持原页；表单方向键不翻书。
- 实际遍历全部 **121 页**：渲染计数 121，峰值 **6 槽、8,798,208 bytes（8.39 MiB）**，最多 1 个活动栅格任务；初始仅首页及下一跨页，没有整本预渲染。
- 真实 PDF 的跨页、单页及高清替换混合操作：峰值 **6 槽、21,860,352 bytes（20.85 MiB）**。每份样本关闭后页槽、基础字节、活动任务及队列全部归零。这不是 GPU 总显存或 PDF 内部堆测量。
- 延迟旧请求后关闭，再换成另一份字节不同、页数不同的文档；旧 121 页响应未覆盖新 1 页会话。每种故障都通过解除拦截后重试回真实文档，再在新页面请求中立即关闭。
- 首轮旋转测试暴露的是 ReportLab 自动交换 MediaBox 的夹具构造问题；核对实际 PDF.js 视口后修正生成器，保留 Rotate=90 并产生真实横向视口，再完整重跑通过。没有放宽断言。

### 图像检查与尚未交付

已目视检查[双页 6–7](evidence/stage-2/pdf-spread.png)、[单页 6](evidence/stage-2/pdf-single.png)、[200% 重绘](evidence/stage-2/pdf-zoom.png)、[混合旋转页](evidence/stage-2/pdf-rotated.png)及[390×844 模拟触屏单页](evidence/stage-2/pdf-mobile.png)。真实中文、插图与源文件一致；旋转样本按原始 PDF 的 90° 指示显示，邻页没有拉伸。

当前无动画、无纸面拖动；窄屏横向 PDF 适合页面时字体较小，需缩放与位置滑块。装帧、运镜、触屏拖动及手机工具栏精修属于阶段 3–4；未声称真机验证。静态阅读完成邻页任务后像素保持不变，不持续空转。

## 阶段 3 — 正反页动画与图书馆状态交接

完成日期：2026-09-16。Commit message：`feat(reader): animate two-sided pages and preserve library state`。

### 变更

- 复用两张静止页面，加一张 24 段网格纸张；双页绕书脊、单页聚焦翻片。正/反面的 PDF 内容独立，背面反转 U 坐标以抵消翻转后的镜像，混合页面尺寸仍保持比例。纸面使用中性无光照材质。
- 先准备并固定旧/新页纹理，再执行 0.64 秒受控弯曲/旋转；拉开镜头给翻动纸面留空间。完成后才提交页码，忙碌期间不排队；跳页及版面/分辨率变更直接显示目标内容。`reduced-motion` 跳过运动到终态。
- 动画由现有帧循环推进，静止阅读停帧；无第二 renderer、相机或 RAF 循环。退出、中途关闭、换书/新视角都清除翻动，旧任务不能再次回填。
- 就地迁移实际修改的 `rigs/camera-orbit-follow.ts` 和 `viewer-contract.ts`，未迁移全仓。进阅读前取消聚焦、收敛 OrbitControls 剩余阻尼；原 Window 全局名字和视角行为保留，`__viewer.getState()` 只读观察真实相机、投影、帧数及 renderer 资源计数。

### 执行与证据

`npm run typecheck && npm run build && npm test` 全部通过，**147 项**；包含原有与阶段 2 全量回归，以及独立 **no-preference 普通动画**上下文。环境 macOS / Chromium 148.0.7778.96；0 非预期浏览器错误、0 外部运行时请求，1 条预期 missing fixture 的 404。[日志](evidence/stage-3/validation.txt) / [结果](evidence/stage-3/results.json)

- 从四个既有视角选择 A-002、进入并退出：相机位置、目标和投影恢复，容差 `1e-7`；控制权恢复、光照暖光及暂停偏好不变；每次 renderer 纹理数 **32 → 32**。这是实际 renderer 对象数量，不是显存字节测量。
- 真实 `[6,7] → [8,9]`：中途页码仍为 6，正面为 7，背面为 8；连续 8 次重复输入没有额外排队。反向沿同一张纸回到 `[6,7]`，静止画布像素与翻前完全相同。
- 目视检查[翻动正面 7](evidence/stage-3/pdf-turn-front.png)、[背面 8](evidence/stage-3/pdf-turn-back.png)和[完成 8–9](evidence/stage-3/pdf-turn-complete.png)：中文阅读方向、人物、汽车和纸面页码与源 PDF 对应，无镜像、倒置或终态换错页。[单页翻动](evidence/stage-3/pdf-single-turn.png)的两面为真实 6/7。
- 普通翻动中 Escape 并选择另一展品后，旧动画未重开阅读；翻动中通过既有视角入口选 gallery 后，新的视角/标题/选中状态优先于阅读快照。
- 用户偏好为 playing 时，静止阅读仍停住共享循环，但不改写该偏好；翻页主动唤醒，退出后背景继续。reduced-motion 的状态观察没有经过 turning 状态，内容路径完整。

### 限制

装帧、书本开合、进入/退出的编辑式运镜和纸面拖动仍待阶段 4。单页采用聚焦翻片，不声称模拟真实纸张物理或柔性书脊。静态末页精确一致不代表所有中间状态已穷举；保留所见中间帧，不用字段断言代替视觉证据。

## 阶段 4 — 装帧、拖动与移动端精修

完成日期：2026-09-16。Commit message：`feat(reader): refine book binding, drag gestures and mobile reading`。

### 变更与设计

- 沿用档案馆蓝黑底、青绿操作和暖金装帧；目录改为舒展的两列（手机三列）、详情保持原有身份，阅读集中为标题/控制/正文三层。只用本地/系统字体，无新运行时远程资源。
- 一个可复用阅读模型：封板、书脊、金边、页块与纸张切口，借用已有 A-002 封面纹理而不重新生成整套封面；共享纹理由图书馆持有，阅读器不误释放。正文继续使用无灯光、无雾、无色调映射材质。
- 0.48 秒短程展书和 0.32 秒合书返回，使用同一相机与帧循环。打开中反向关闭从当前进度开始；明确的新视角/换书立即结束阅读状态，不允许旧动画稍后覆盖。它是编辑式阅读过渡，不声称把背景实例书物理飞到桌面或进行布料模拟。
- 鼠标/触摸横向拖页，超过阈值释放提交，回拖取消；目标就绪前保持旧内容，提交前不更新页码。支持 pointer cancel、native touchCancel、多指取消、模拟失焦、横竖视口变化与捕获释放。静止持页不继续 RAF 空转。
- 放大时手势改为平移，原生位置滑块作为键盘/辅助输入替代；阅读 DPR 上限 2，退出恢复大厅原值。自动单页阈值 900px，正文区域按头/底栏实际高度留白，不靠固定假高度挤压文档。

### 执行与结果

最终串行 `npm run typecheck && npm run build && npm test` **全部通过，170 项**；macOS / Chromium 148.0.7778.96；0 应用/非预期浏览器错误、0 远程运行时请求。预期 404 仍单独记录。[日志](evidence/stage-4/validation.txt) / [结果](evidence/stage-4/results.json)

- 保留前 3 阶段回归；四视角相机/投影与偏好恢复，renderer 纹理 **32 → 32**。121 页遍历仍为 6 槽 / 8.39 MiB 峰值；真实高分辨率替换仍低于 48 MiB。
- 鼠标正反向释放各完成一跨页；回拖和 pointercancel 后回到像素完全相同的原页；拖住不动时共享帧计数保持不变。拖动中 resize 到单页后仍为原锚点。
- CDP 原生 Chromium 触摸输入实际经过浏览器 Pointer Events：普通模式触拖提交、touchCancel、多指取消、200% 平移；reduced-motion 也完成触拖/返回，释放前不提前提交。
- 视口 **390×844、320×568、844×390**，触屏上下文 **DPR 2**：无水平溢出；头栏不侵入画布，画布不侵入底栏；主要触摸按钮高度 >=44 CSS px。
- 首轮增大控件造成桌面窄高布局最后一排被截，已调整目录列数与间距并保留原验收。另一轮实际诊断捕捉到 `.primary:hover` 的 `translateY(-2px)` 导致手机按钮逐帧 **625 / 627px** 循环（hover true/false 交替）；删除位移动效，新增连续 RAF 位置稳定检查通过，没有用强制点击规避。
- 图像复核发现聚焦单页翻动时固定书脊成为悬空装饰，已随该模式的静态装帧一起隐藏；同时按实际纸面深度限制镜头后退，避免手机持页过度缩小。修改后重跑全链通过并重拍证据。

### 已查看的图像

[大厅窄屏](evidence/stage-4/mobile.png) · [紧凑桌面](evidence/stage-4/compact.png) · [真实文档入口](evidence/stage-4/pdf-phone-entry.png) · [装帧与双页](evidence/stage-4/pdf-bound-book.png) · [展开中](evidence/stage-4/pdf-opening.png) · [鼠标持页](evidence/stage-4/pdf-drag-held.png) · [触屏持页](evidence/stage-4/pdf-touch-held.png) · [手机 200% 中文](evidence/stage-4/pdf-phone-zoom.png) · [平移后](evidence/stage-4/pdf-phone-pan.png) · [320×568](evidence/stage-4/pdf-phone-320x568.png) · [844×390](evidence/stage-4/pdf-phone-844x390.png) · [正面](evidence/stage-4/pdf-turn-front.png) / [背面](evidence/stage-4/pdf-turn-back.png)。

这些是原文件在 WebGL 场景中的实际画面。手机 200% 中“妈妈和奶奶正在忙。”可清楚辨认，平移能浏览被视口裁出的部分；触屏中间帧中的真实第 7 页阅读方向正确，没有悬空书脊或镜像。

### 限制

没有物理手机、Safari/WebKit 或低端 GPU 实测，不将模拟触屏称作真机。适合页面会忠实保留横向 PDF 的大面积留白和相对小字号，窄屏细读应放大/平移；不能把不可重排的 PDF 承诺成自适应文字排版。单页仍采用聚焦翻片；关闭过渡为编辑式返回而非全馆空间中的连续飞行。音乐与最终子路径/全量交付检查仍待后续阶段。

## 阶段 5 — 核心验收、固定镜头与静态交付

完成日期：2026-09-16。Commit message：`feat(viewer): stabilize page turns and complete core delivery checks`。

### 用户反馈与实现收尾

- 按用户追加反馈，**移除翻页/持页时的镜头后退**。阅读相机保持固定，只把纸张旋转后的深度限制在可用空间内，避免为躲开纸张而缩远整本书；保留入场/离场的短程过渡。
- 右上角增加“收起侧栏 / 展开侧栏”；收起时场景使用空出的宽度并移除隐藏焦点目标。进入全屏默认收起，仍能手动展开；退出恢复原先展开/收起状态，不重置视角、暂停或光照。
- PDF 初始失败立即销毁文档任务，首面尺寸检查用 finally 清理；页面级重试重试所请求页面，不静默跳回首页。生成的 PDF.js 支持目录构建时先清理，避免更新后残留旧资源；不清理书库或人工维护的 vendor 源码。
- 锁定浏览器验证依赖 `playwright==1.60.0`；正常测试只需其对应 Chromium，不需要字体生成工具。

### 资源许可收尾

实际核对锁定包内 CMap、标准字体、各 WASM 及项目依赖的完整许可，不能仅凭 `pdfjs-dist` 的 Apache-2.0 标签推定每个支持文件同许可。

- Liberation Sans 实际为 **1.07.4 / GPLv2 + 字体例外**。已附官方同版本 SFD 源码发行包；由于 PDF.js 随包 TTF 与原版 TTF 不完全相同，还提供实际四个变体的完整可编辑 TTX、GPL 文本、原字体哈希和重建脚本。
- `python3 scripts/package-font-sources.py` 用 fontTools 4.63.0 实际重建检查四个变体的字形顺序、全部轮廓与提示指令、水平度量和 cmap 一致；不声称编译后 TTF 字节相同。没有替换或改动运行时字体，不引入跨版本字体风险。
- Three.js MIT、postprocessing Zlib、QuickJS/包装 MIT 及字体/解码库许可一并保留，完整详情见[静态第三方资源说明](../public/vendor/README.md)。源码包不会被首页自动加载，部署不能省略相关许可与源码文件。

### 验证与观测

1. **干净安装**：`npm ci --no-audit --no-fund` 成功，31 个包；Node 24.14.1。[安装日志](evidence/stage-5/npm-ci.txt)
2. **串行全链**：`npm run typecheck && npm run build && npm test` 全部通过，**231 项**；macOS、Python Playwright 1.60.0 / Chromium 148.0.7778.96。[日志](evidence/stage-5/validation.txt) / [完整结果](evidence/stage-5/results.json)
3. **固定构图与全屏**：翻页正面、背面、鼠标持页的相机数组与翻前完全一致；新旧侧栏状态均测试了进全屏、手动展开和退出恢复。[正面](evidence/stage-5/pdf-turn-front.png) / [背面](evidence/stage-5/pdf-turn-back.png) / [全屏收起侧栏](evidence/stage-5/fullscreen-collapsed.png)
4. **12 轮会话**：混合开书、翻页、尾页、单页/200% 和关闭；每轮开启只有 1 个真实 PDF worker，关闭后均为 **0 个 worker、32 个 renderer 纹理、258 个几何体**。几何体为一次创建后复用，数量没有逐轮上升；最大页缓存 6 槽 / **21,860,352 bytes（20.85 MiB）**。121 页遍历仍保持 6 槽 / 8.39 MiB。
5. **本地时延样本**：冷开 **811.4 ms**，后续打开中位 **799.7 ms**，翻页中位 **801.05 ms**。包含 Playwright 输入/等待、0.48 秒展书及 0.64 秒翻动，不能当作低端设备性能保证。初始 JS/CSS 合计 **699,830 bytes**（简单 HTTP 服务未 gzip、不含 HTML），没有 reader/worker/PDF 请求。按需栅格化不等于所有服务器都按页传输 PDF 字节；不支持 Range 的服务可返回整个选中文档，但绝不预载全部书库。
6. **子路径**：另外构建 `captures/checks/subpath-site/archive/`，实际 HTTP 访问 `/archive/`。原文 PDF 哈希与许可记录相同；真实模块 worker 和标准字体从正确子路径取得；中文 CMap、WASM、GPL 文本、第三方通知和两份源码包逐字节一致，没有根路径漏网请求。[画面](evidence/stage-5/pdf-subpath.png) / [子路径构建日志](evidence/stage-5/subpath-build.txt)
7. **后台边界**：headless Chromium 中新标签/bringToFront 后各标签仍报告 visible，未把它当成后台证据。显式模拟 `document.hidden` / visibilitychange 检查了环境/翻页停帧及恢复；另执行原生 CDP frozen/active 后确认可继续阅读。模拟范围已记录，没有声称 OS 后台驻留实测。

全链无应用或非预期浏览器错误、无外部运行时请求；唯一 404 来自有意的 missing fixture，保存在 expected_errors 而非隐藏。测试也修正了“原生 fullscreenElement 已变、fullscreenchange UI 事件尚未处理”的等待时序：等待真实状态及相应可访问标签，而非放宽功能断言。

### C01–C10 对照

| 标准 | 阶段 5 结论与证据 |
| --- | --- |
| C01 | 真实 CC BY 中文 PDF、原文/部署 SHA-256、正文/插图对照、署名与权利文件 |
| C02 | 1/5/6/10/121 页，单双页顺序、首尾空白、无效跳页、横竖锚点 |
| C03 | 正反面/终态图像，前后循环像素相同，回拖/pointercancel/touchCancel、多指；镜头固定 |
| C04 | 桌面与 390×844/320×568/844×390、DPR2 模拟触摸；放大后中文清楚，工具栏不盖正文 |
| C05 | 迟到旧文档不覆盖新文档，重复命令锁定，加载/翻动/开合中关闭，新视角优先，失败重试 |
| C06 | 121 页与 12 轮会话的实际页槽/字节/renderer 计数及真实 worker 终止；不是 JS 堆推算显存 |
| C07 | 原有目录/拾取、四视角、光照、暂停、焦点均保留；侧栏/全屏不改写偏好 |
| C08 | 普通/reduced-motion、键盘、原生模拟触摸，持页/静读停帧与受控后台检查 |
| C09 | 新鲜 dist + 独立 `/archive/` 构建经过真实 HTTP；本地 worker/字体/CMap/WASM/许可源码 |
| C10 | 404、损坏、密码、超尺寸明确反馈，可关闭、重试恢复并继续浏览 |

阶段 5 当时的范围仍是已列明的浏览器、样本与模拟设备；未实现 OCR、文本选择、所有 PDF 特性、物理手机/Safari 或低端 GPU 认证。3D 像素不能替代标准原文工具的可访问性。当时音乐尚未完成，随后由下列阶段 6 交付。

## 阶段 6 — 授权钢琴声景与最终整体交付

完成日期：2026-09-16。Commit message：`feat(soundscape): deliver licensed piano music and final regression`。

### 音源与权利

从 Kevin MacLeod 的 Incompetech 目录选取同一原创钢琴作品的两个音轨。目录以 “Music by Kevin MacLeod” 发布实际 MP3，并为所选曲目生成 CC BY 4.0 署名；文件内嵌 title/artist 标签也指向 Kevin MacLeod，未列第三方演奏者或唱片公司。许可的对象是可下载音轨本身，不以“古典作品可能公版”推定录音权利。

| 本地文件 | 标题 / ISRC | 时长 / 字节 | SHA-256 |
| --- | --- | --- | --- |
| `meditation-01.mp3` | Meditation Impromptu 01 / USUAN1100163 | 212.820 s / 7,042,622 | `ac1332a12fe020cbeee206c7f33a82e29109d5ce63636e3302454e3bdfc36187` |
| `meditation-02.mp3` | Meditation Impromptu 02 / USUAN1100162 | 249.104 s / 8,261,798 | `4e7ead76cfdda0979ff7d771fbbc3dbb312ca80ce25b78f3cdcaef07fcc7c2da` |

两份文件仅改本地文件名，未转码、剪辑或标准化。`ffprobe` 记录时长/bitrate/title/artist，`ffmpeg` 完整解码到 null sink 无错误；最终浏览器回归也让两首真实文件的 `currentTime` 前进。没有声称完成主观音质或物理扬声器试听。[探针/完整解码日志](evidence/stage-6/audio-probe.txt)。作品/具体录音区分、出处、必需署名、哈希与限制见[权利记录](../public/music/RIGHTS.md)，来源目录原始字段见 [`source-evidence.json`](../public/music/source-evidence.json)，官方 CC BY 4.0 legal code 以本地文件保存。

### 最小播放器

- 一个原生 `HTMLAudioElement`，没有 Web Audio、播放器依赖或第二路声音。页面打开/展开面板均不设置 `src`、不下载、不调用 `play()`；用户点按后只加载所选 MP3。
- 面板提供播放/暂停、静音、音量和两曲选择；曲目结束按顺序循环。切歌暂停并移除旧源，再用同一元素加载新源。音乐不接管 Three.js 调度、场景暂停、光照、相机或阅读状态。
- 只把静音/音量写入 `localStorage`；刷新后恢复偏好但不恢复源或播放。进入阅读后标题栏仍能打开同一面板，换书与关闭阅读不新建或停止用户已播放的音乐。
- `visibilitychange` 隐藏时暂停，显示时仅恢复隐藏前确实播放的状态；用户主动暂停不会误恢复。拒绝的 `play()` Promise 和 404 都留在音乐面板，提示重试且不触发全局错误；失败源可用同一按钮恢复。
- 桌面、阅读和 390×844 模拟触屏均检查；主要播放/静音按钮为 44 CSS px。[桌面](evidence/stage-6/music-player.png) / [阅读中](evidence/stage-6/music-reader.png) / [移动端](evidence/stage-6/music-mobile.png)

### 最终验证

1. `npm run typecheck && npm run build && npm test` 串行通过，**273 项**；macOS、Node 24.14.1、Python Playwright 1.60.0 / Chromium 148.0.7778.96。没有新增 npm 依赖。[完整日志](evidence/stage-6/validation.txt) / [结构化结果](evidence/stage-6/results.json)
2. 两首真实 MP3 都在用户动作后由同一个元素播放；暂停停表、切歌换源、合成 `ended` 生命周期从第 2 首回到第 1 首。加载前无 music 请求；最终首页只有 JS/CSS **705,894 bytes**（简单 HTTP、未 gzip、不含 HTML），没有 PDF/reader/worker/音频预载。
3. 音量 0.55 与静音偏好经 reload 保留，但 reload 后 `src` 为空且不播放/请求。阅读期间音乐继续，关闭阅读也继续；音乐拒播后真实 PDF 仍进入 ready。
4. 受控 hidden/visible 分支验证播放中音乐暂停/恢复，以及用户已暂停时不恢复。headless 标签页无法产生可信 OS 后台状态，因此该项明确属于生命周期模拟；未声称 iOS/Android 锁屏或浏览器节能策略实测。
5. 404 音频产生明确的局部提示，撤销故障后同按钮播放成功。最终结果中的两个 expected 404 分别是有意的 PDF missing fixture 和音频 missing fixture；没有其它页面、媒体、WebGL 或控制台错误。
6. `/archive/` 静态站点实际从 `/archive/music/meditation-01.mp3` 播放，权利链接也留在 base 内；两份 MP3、权利记录、来源 JSON 和本地 legal code 与 `public/` 逐字节相同，所有运行时请求都留在本地部署 origin。[子路径画面](evidence/stage-6/music-subpath.png) / [构建日志](evidence/stage-6/subpath-build.txt)
7. 阅读 C01–C10、固定翻页镜头、全屏侧栏、12 轮资源回收和字体源码核验在同一最终套件中全部重跑，无回退。

### 阶段提交清单

| 阶段 | Commit | 内容 |
| --- | --- | --- |
| 1 | `4338214` | 真实中文 PDF、TS/PDF.js 本地基线和 3D 可读性 |
| 2 | `08969de` | 单/双页完整阅读、有界可取消缓存与错误样本 |
| 3 | `490804a` | 3D 正反页动画、共享状态恢复与增量 TS 迁移 |
| 4 | `3809058` | 装帧、鼠标/触屏拖页和移动端精修 |
| 5 | `ade8e68` | 固定翻页镜头、全屏侧栏、C01–C10 与静态许可交付 |
| 6 | `9b28276` | 两首授权钢琴录音、单实例播放器及 273 项最终回归 |
| 7 | `a99da06` | 多区域角色/NPC 漫游、朝向修复及 311 项回归 |
| 性能 | `f9e161d` | 静态装饰合批、角色实例化与 draw call 回归上限（315 项） |
| TS 拆分 | `563cbd5` | `main.js` 拆为职责单一的 TS 模块 |
| TS 完成 | 本提交 | `scene`、`post-stack` 迁为 TS，移除 `allowJs` |

截至阶段 6，阅读与音乐目标完成。物理设备/Safari/低端 GPU 或锁屏音频认证、OCR/文本层、注释/搜索/云同步、任意 PDF 上传、音频淡入淡出/空间化/Media Session、Service Worker 离线缓存均未作为交付宣称。随后用户明确启动下列角色阶段。

## 阶段 7 — 多区域角色自由漫游与环境 NPC

完成日期：2026-09-16。Commit message：`feat(characters): add multi-level roaming and ambient NPCs`。

### 空间与表现

- 新增一个青色档案员玩家和六位不同配色的环境访客。全部角色由 `characters.ts` 使用 Three.js 球体、圆柱、盒体和圆环生成，步态由真实位移驱动；没有下载模型、贴图、骨骼动画，也没有新增依赖或许可文件。
- 玩家采用最小运动学控制：速度 4.4 units/s、身体半径 0.48。“光梯”开放 **13 个支持面**：地面中庭、阅读平台、七层弧形书廊、三座四层连接桥和观景环。环/弧使用实际半径与角度，桥使用局部长度/宽度，每区使用场景真实高度；地面六座展台另以半径 1.95 加身体半径的圆形障碍表示。
- 用户指出移动方向与造型不齐后，定位到共享临时向量在碰撞约束中被改写、转向却继续读取它的根因。玩家和 NPC 现均以**约束后的实际位移差**设置正面，取消会产生侧滑的转向追赶；新增朝向点积回归。
- 六位 NPC 的速度为 1.05–1.45 units/s，使用固定种子的局部极坐标目标，交替行走和停留；落点避开展台，受阻超过阈值后重新选点。它们随环境暂停/reduced-motion 停止，玩家输入独立可用。
- 删除入口处四个会挡住第三人称镜头的旧静态尺度人偶；上层和中心平台的静态访客保留。移动角色共享几何构造并由原场景遍历统一释放。

### 控制与状态交接

- 右侧“漫游”进入即时第三人称构图；`WASD`/方向键相对镜头移动，原 OrbitControls 继续负责拖拽环绕和滚轮距离。“光梯”下拉框及 `PageUp`/`PageDown` 切换区域并保存各区最后位置；手机显示 44 CSS px 四向控制盘、区域选择和退出键。
- 接近展台边缘 2.2 units 内才显示真实书名与 `E`/触控入口，直接复用 `showBook()` 和稳定 `A-xxx` ID。目录、画布拾取和预设视角仍可独立使用，角色不是阅读前置条件。
- 详情和 PDF 阅读清空移动键并暂停玩家，相机控制权交给原近观/阅读流程；关闭后回到完全相同的玩家坐标。选择预设视角或退出漫游会隐藏玩家并恢复进入前视角。
- `blur`、visibilitychange、pointer cancel 和阅读入口不会留下“按键卡住”。现有 `window.__viewer.getState()` 只增加只读 walk 状态，没有新建调试全局或第二条渲染循环。

### 验证

1. `npm run typecheck && npm run build && npm test` 串行通过，**311 项**；macOS、Node 24.14.1、Python Playwright 1.60.0 / Chromium 148.0.7778.96。[日志](evidence/stage-7/validation.txt) / [结果](evidence/stage-7/results.json)
2. 玩家进入后相机距离保持 4–14 units；持续向外移动准确停在 33.72 地面边界，朝向与实际位移归一化点积大于 0.999。实际键盘路线走近 A-001 后出现交互，`E` 打开对应稳定 ID；关闭详情和完整 PDF 往返后玩家坐标逐值相同。
3. 六位 NPC 在 reduced-motion 默认暂停时坐标不变；用户恢复环境后，多位访客真实移动，全部仍在环带内且与每座展台保持至少 2.42 units 中心距离；再次暂停后坐标保持不变。
4. 逐一选择 13 个光梯目的地，玩家均位于对应真实高度和声明支持边界内；连接桥 B 还能沿桥面实际移动，不只是传送落点。返回地面恢复该区旧坐标，`PageUp`/`PageDown` 与下拉框状态一致。重复进入漫游的 renderer 几何计数保持 252，不增长。最终初始 JS/CSS 为 **718,902 bytes**（简单 HTTP、未 gzip、不含 HTML），较阶段 6 增加 13,008 bytes；没有角色模型或新网络资源。
5. 最终阅读的 12 轮纹理/worker 回收、固定镜头、音乐、错误恢复与 C01–C10 均在同一套件中重跑。390×844 原生 Chromium 模拟触摸可长按移动，touchCancel 后立即停住，包含光梯的 HUD 完整留在视口；`/archive/` 也实际进入漫游。模拟触控不等于物理手机认证。
6. [玩家](evidence/stage-7/walk-player.png) / [近距离交互](evidence/stage-7/walk-interact.png) / [NPC](evidence/stage-7/walk-npcs.png) / [四层书廊](evidence/stage-7/walk-upper.png) / [观景环](evidence/stage-7/walk-observation.png) / [移动端](evidence/stage-7/walk-mobile.png) / [子路径](evidence/stage-7/walk-subpath.png)。全链浏览器错误 0、外部运行时请求 0；两个 expected 404 仍仅为受控 PDF/音频失败样本。

### 明确限制

光梯是离散区域切换，不模拟连续升降；场景没有可供真实攀爬的楼梯。跳跃/重力、镜头遮挡碰撞、角色与 NPC 之间的刚体阻挡、人群避让、对话/任务、跨刷新位置保存和多人联机均未实现。NPC 是地面层的有界环境行为，不是通用 AI；这些能力应在真实需求出现时单独设计，而不是为当前六人场景加入物理引擎或 ECS。

## 性能 — 静态装饰合批与角色实例化

完成日期：2026-09-23。Commit message：`perf(scene): batch static decoration and instance character bodies`。

### 起因与测量

项目评审时在 headless Chromium 中插桩统计 WebGL 调用：全馆总览每帧约 **832 次** draw call（含后处理），而实际可渲染对象只有 816 个——几乎每根栏杆、桥面横档、展台构件、地面刻线和 NPC 身体部件都各占一次绘制。主要来源：观景环 128 根栏杆、三座桥共 126 个构件、96 条独立地面刻线与其余环线、阅读平台约 90 个盒体、六件典藏各 17 个部件（含一个透明度为 0 仍会绘制的拾取代理），以及 7 个角色各 10 个部件。

### 变更

- 新增 `rigs/static-merge.ts`：在首帧前把某个根节点下可见、静态的网格按材质（及遮挡角色）烘焙为单个 `Mesh`，线条/环线统一转为单个 `LineSegments`。材质共享而非复制，暖光切换仍作用于合并后的绘制；镜像变换、带子节点、多材质或带 `userData` 的对象不合并。
- `scene.js`：七层书廊的实例化书架、书、书页、标签、黄铜和灯带改为跨层共享一个 `InstancedMesh`（标签与黄铜同材质也合一）；分区标牌因每层贴图不同仍各一次。每件典藏在自身根节点内合并刚性部件，漂浮/转向动画不变；拾取代理改用不可见材质，只参与射线检测。全场景最后一次 `mergeStatic()`，保留星核旋转部件、尘埃、轨道环、典藏根节点和选中光环。地面、七层楼板和三座桥面合并为一个遮挡体，拾取遮挡语义不变。
- `characters.ts`：保留原有 Object3D 骨架计算步态，身体部件改由 5 个共享 `InstancedMesh` 绘制；每个角色的服装与点缀色走 `instanceColor`，点缀的自发光通过一行着色器补丁乘以实例色，与原先逐角色材质一致。访客占前部实例槽，玩家占末尾，隐藏玩家只需缩减实例数。玩家脚下光环和信标仍是普通子网格。
- `tests/check_scene.py`：测试页注入 WebGL 调用计数，四个预设视角每帧 draw call 不得超过 140；结果写入 `render_observations`。

### 验证

1. `npm run typecheck && npm run build && npm test` 串行通过，**315 项**（原 311 项 + 4 项 draw call 上限）。[日志](evidence/perf-1/validation.txt) / [结果](evidence/perf-1/results.json)
2. 每帧 draw call（含后处理，1440×900）：总览 832 → **103**，中庭 436 → 70，书廊 172 → 49，穹顶 802 → 101；390×844 下总览 826 → 102。renderer 几何数 245 → 73，纹理数 32 不变。[测量](evidence/perf-1/measurements.json)
3. 普通动画下每帧 requestAnimationFrame 主线程耗时（三次取中位，M 系列 Mac + Metal ANGLE）：总览 1.44 → 1.04 ms，穹顶 1.60 → 1.08 ms。这是本机 CPU 提交开销，不是 GPU 帧时间，也不代表低端设备。
4. reduced-motion 暂停下，对四个视角、典藏近观和漫游画面逐像素比较合批前后截图（桌面 + 手机）：差值超过 8/255 的像素均不超过 0.12%，集中在透明线条与全息星核叠加处（透明物体排序改变所致），目视无差别。[放大对照](evidence/perf-1/compare-overview.png)
5. 初始 JS/CSS 为 **721,968 bytes**（+3,066），合并逻辑为自写数组拼接，没有引入 `BufferGeometryUtils` 或新依赖。

### 明确限制

合并后的静态网格不再逐件视锥剔除，近景视角会多处理少量顶点，但绘制次数显著减少。六件典藏仍各约 5 次绘制（封面贴图与材质不同），七块分区标牌各 1 次；这些是有意保留的边界，不是遗漏。新增静态装饰应继续走 `batch()` 或 `mergeStatic()`，否则 draw call 上限检查会失败。

## 重构 — 拆分 main.js 并完成 TypeScript 迁移

完成日期：2026-09-23。Commit message：`refactor(app): split main.js into typed TypeScript modules` 与 `refactor(scene): finish the TypeScript migration`。

### 变更

- 原 `main.js` 的 `start()` 是约 400 行的闭包，混合了漫游、拾取、音乐、侧栏/全屏、键盘和渲染循环。现拆为：`main.ts`（视角、典藏详情、阅读入口、键盘分发、生命周期与每帧调度）、`walk-mode.ts`（漫游输入、HUD、光梯与相机跟随）、`picking.ts`（拾取与悬停提示）、`music-player.ts`、`layout-controls.ts`（侧栏与全屏）、`render-loop.ts` 和 `dom.ts`（类型化查找、播报、视角标题）。模块之间用显式依赖和回调连接，没有新增事件总线、全局状态或框架。
- `scene.js`、`rigs/post-stack.js` 迁为 TS：书目 `CatalogRecord` 直接复用阅读器的 `ReadingDocument` 类型（仅类型导入，不把 reader 拉进首屏包），实例化行使用具名元组 `Row`，后处理选项有明确类型。`tsconfig.json` 移除 `allowJs`，只检查 `*.ts` 与 `rigs/*.ts`；构建脚本 `scripts/*.mjs` 仍为 Node 脚本。
- 行为、监听器注册顺序、DOM 契约、`window.__sceneReady` / `window.__viewer` 均不变。

### 验证

1. `npm run typecheck && npm run build && npm test` 串行通过，**315 项**。[日志](evidence/ts-1/validation.txt) / [结果](evidence/ts-1/results.json)
2. reduced-motion 暂停下，四个视角、典藏近观和漫游画面（桌面 + 手机）与合批后的构建逐像素相同（差异像素 0%）；每帧 draw call、renderer 几何和纹理数也完全一致。
3. 初始 JS/CSS 为 **722,797 bytes**（拆分前 721,968）；阅读模块仍单独按需加载。

### 明确限制

这是结构迁移，不改变功能。未开启 `noUnusedLocals` 等更严格选项；`scene.ts` 中两种未使用的旧材质原样保留，留待有明确需求时清理。

## 单人本机书库 — 导入、管理与独立阅读

用户授权：只供本人使用，不考虑分享；实现方决定技术细节，每个 task 独立 commit。实现保留原 Three.js/原生 DOM、六件展陈、漫游、音乐和按需 PDF 阅读，不引入账号、云存储或外部数据库。

### 提交

- Task 1 `e6ad78a`：确定本地书库计划与共享契约。
- Task 2 `1962100`：SQLite/不可变原件、串行 PDF Worker、本机 HTTP API 与持久化回归。
- Task 3 `eb63419`：真实书库与六展台解耦、分页检索、集合筛选、直接阅读与中性封面。
- Task 4 `3a3aec6`：管理页、批量上传、任务/重试/去重、元数据/集合、上架/下架、草稿预览与新版本。
- Task 5 `fix(library): harden recovery and verify private workflows`：独立审查后的数据目录锁、并发上传所有权、崩溃恢复临时文件、共享页面尺寸边界、开发 HMR 回环监听，以及以下实际验证与运维说明。

### 实际验证

1. `npm run typecheck` 与 `npm run build` 通过；`npm run test:library` **13/13** 通过。真实 HTTP/隔离目录覆盖原始字节、10 页样本、草稿/上架、检索集合、去重、坏文件隔离、失败/成功换版、服务重启、206/416、外部 Origin/缺失令牌、字面通配符、双实例、重复 PUT、前 1024 bytes PDF 签名、崩溃残留恢复及导入/阅读尺寸一致性。
2. `npm test` **312 项**通过，Chromium 148.0.7778.96 / Python Playwright 1.60.0，浏览器应用错误 0、外部运行时请求 0，受控样本的 2 个预期 404 保留。删除 3 项文案/非空/原始 href 写法断言；原文链接现在实际下载并校验哈希，而不约束 URL 写法。
3. 实际生产 `npm start`，隔离数据目录：管理页一次导入中文 PDF、1 页 PDF 和损坏 PDF；两个成功书目为草稿，坏文件有可重试错误。编辑作者、分类、集合和许可，上架后从主场景直接打开并翻页，关闭后纹理/字节归零且焦点回到书库入口。
4. 实际管理回归：复现未保存字段被上架覆盖、网络延迟下任务首次就绪而书目未刷新；修复后上架同时保存编辑，版本完成只更新文件状态。通过真实文件替换验证失败保留 121 页旧版、成功切换 10 页新版本且未保存简介不丢失。创建超过 12 项历史任务，切到任务第 2/3 页后，第 1 页任务完成仍会更新书目。
5. 原进程关闭后完整复制数据目录，使用恢复目录真实重启；7 本书的书目和稳定 ID 保留，选中原件 SHA-256 与 SQLite 记录一致。未把单独复制运行中 SQLite 主文件作为备份证明。
6. 实际 390×844 / DPR 2 与 320×568 检查：管理、书库、草稿预览与单页阅读无横向溢出；漫游中开书库清空输入，关闭恢复相机控制。截图在忽略目录 `captures/private-library/`：`admin-mobile.png`、`admin-desktop.png`、`catalogue-mobile.png`、`draft-preview-mobile.png`、`reading-mobile.png`、`archive-compact.png`。
7. 实际 `npm run dev` 的主场景与管理页可用，Vite HMR 已连接。修复前 HMR 监听 `*:24678`，修复后进程只有 `127.0.0.1:4192` 一个 TCP 监听；生产也仅回环监听。端口 4191/4192 为本次隔离 smoke，不改变默认 4178。
8. 本机物理音频输出不可用时，真实 MP3 已加载/解码但 CoreAudio 时间停在 0.02322s。仅测试启动参数改用 `--disable-audio-output` 空输出端，实际时间推进至 6.36s，未修改播放器逻辑或伪造 currentTime；回归的播放、暂停、换曲仍测试真实文件。

### 范围与运维

默认 `~/.stellar-library`，可通过 `STELLAR_DATA_DIR` 指定；先停止服务再完整备份目录。目录锁由独立 SQLite EXCLUSIVE 事务持有，OS 在进程终止后释放，不需要过期 PID 文件清理。导入上限 250 MiB/5000 页、处理 2 分钟、封面长边 512、文字提取 200 万字符；阅读缓存仍为 6 页/48 MiB。资料不会进入前端构建，导入新书无需改源码或重新构建。

未声称已经实现 OCR、EPUB、全文搜索、AI、公开分享或百万本规模认证；没有物理手机/低端设备、磁盘加密或真实扬声器输出验收。静态 `/archive/` 仍可用于原展陈，个人 Node 服务使用根路径构建。主 JS 约 696 kB 的 Vite 体积警告保留，不通过提高阈值掩盖。
