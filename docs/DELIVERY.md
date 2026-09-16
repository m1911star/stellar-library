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

## 待继续

阶段 3：翻页与完整场景交接；阶段 4：装帧/视觉/拖动/移动端；阶段 5：C01–C10 全量回归与部署；阶段 6：授权钢琴音乐及最终整体交付。
