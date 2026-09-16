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

## 待继续

阶段 2：静态单/双页完整阅读、有界缓存、取消与边界文档；阶段 3：翻页与完整场景交接；阶段 4：装帧/视觉/拖动/移动端；阶段 5：C01–C10 全量回归与部署；阶段 6：授权钢琴音乐及最终整体交付。
