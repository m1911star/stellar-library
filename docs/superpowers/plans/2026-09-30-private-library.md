# 单人私有书库 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有 3D 图书馆中增加无需改源码即可使用的持久化个人 PDF 书库，包含单本/批量导入、处理状态、元数据编辑、集合整理、上架/下架、新版本和真实阅读。

**Architecture:** 单人本机应用：Node HTTP 服务只监听 127.0.0.1，同源提供 API 与 Vite 开发/构建后的页面。SQLite 是书目和任务的事实来源；仓库外的磁盘目录保存内容寻址原件及派生资源。独立 Worker 串行处理 PDF，目录分页获取，场景六件虚构典藏与真实书库独立；现有按需渲染、PDF.js 和 6 页/48 MiB 缓存继续复用。

**Tech Stack:** Node.js 24、node:sqlite、node:http、node:worker_threads、PDF.js 6.3.289、@napi-rs/canvas、Vite 8、strict TypeScript、Three.js、原生 DOM。

---

## 已批准的决定

- 用户授权自主决定实现细节；不考虑分享，只供本人本机使用；每个 task 单独 commit。
- 使用当前工作目录的新分支 `feat/private-library`；不移动用户未跟踪的 `reader-engine-research.md`。
- 不建设账号/云服务/多租户。仅本机访问不是加密或防御其他本机进程的承诺；拒绝外部 Host/Origin，写操作需要会话令牌。
- 默认数据目录为 `~/.stellar-library`，可通过 `STELLAR_DATA_DIR` 改为绝对目录。原件不进入 Git、public 或 dist。
- 首阶段只导入 PDF；不接受远程 URL 抓取，不做 OCR、EPUB、AI 或全文检索。提取的文本保存为后续可重建的派生数据。
- 新书默认草稿，上架仅表示在个人阅读目录中显示，不产生公开 URL 或分享能力。
- 管理后台 `/admin.html`；主场景“我的书库”入口使用分页列表与集合过滤，不创建每本书的 3D 模型。
- 现有六件展陈及中文示例仍可在静态预览中使用；静态预览没有个人书库 API，必须真实提示启动本地服务，不伪造目录。

## 数据契约

共享类型定义在 `library-contract.ts`，前后端只引用同一份契约。

```ts
export type LibraryMetadata = {
  title: string; author: string; description: string; language: string;
  category: string; collection: string; sourceUrl: string; license: string;
};
export type LibraryBook = LibraryMetadata & {
  id: string; published: boolean; addedAt: string; updatedAt: string;
  versionId: string; filename: string; bytes: number; pageCount: number;
  sha256: string; fileUrl: string; coverUrl: string; rightsUrl: string;
  textAvailable: boolean;
};
export type ImportStatus = 'uploading' | 'queued' | 'processing' | 'ready' | 'failed' | 'duplicate';
export type ImportJob = {
  id: string; filename: string; bytes: number; status: ImportStatus;
  bookId: string | null; duplicateBookId: string | null; error: string | null;
  createdAt: string; updatedAt: string; canRetry: boolean;
};
```

### HTTP 接口

响应均为 JSON（文件/封面/许可说明除外）。错误返回 `{ error: string }`，不泄漏堆栈。写操作携带 `X-Library-Token`；令牌由同源 `GET /api/library` 返回，每次服务启动重新生成。

- `GET /api/library` → `{ mode: 'local', dataDirectory, maxUploadBytes, token }`。
- `GET /api/books?q=&collection=&published=true|false|all&page=1&pageSize=24` → `{ items, total, page, pageSize, collections }`；默认仅已上架，最多 100 项/页。按新增时间及 ID 稳定排序；搜索标题、作者、分类、描述、集合，中文使用字面子串，不宣称分词全文检索。
- `GET /api/books/:id` → 书目及当前版本；管理预览可查看草稿。
- `PATCH /api/books/:id` → 修改元数据或 `published`，返回更新书目；标题不能为空；来源只接受空值或 HTTP(S) URL。
- `GET /api/books/:id/file?version=:versionId` → 原件，支持 HEAD、单段 Range、206/416，Content-Type 为 application/pdf；不得拼接用户文件名作为磁盘路径。
- `GET /api/books/:id/cover?version=:versionId` → 实际第一页生成的 WebP 封面。
- `GET /api/books/:id/rights` → 来源、许可、自用说明，不冒充已核验分发权利。
- `GET /api/imports?page=1&pageSize=50` → `{ items, total, page, pageSize }`。
- `GET /api/imports/:id` → 单个任务。
- `POST /api/imports`，body `{ filename, bytes, bookId? }` → 创建上传任务。bookId 存在时为该书导入新版本。
- `PUT /api/imports/:id/file` → PDF 原始二进制流，写入 incoming 临时区，校验实际长度和 250 MiB 上限；完成后返回 queued/duplicate 任务。
- `POST /api/imports/:id/retry` → 仅对保有上传原件的失败任务重新排队。

## 存储和状态不变量

SQLite 使用 WAL、外键和事务，表为 books、versions、imports。文档 ID 和版本 ID 为 UUID，不等于文件名、数组下标、哈希或 URL。原件按 SHA-256 去重，重复导入显示已有书籍，不静默创造另一份记录。新版本处理成功后才原子切换书籍当前版本；失败不得损坏旧版本。元数据更新不改原件。

文件布局：

```text
<data>/library.sqlite
<data>/incoming/<import-id>.pdf
<data>/objects/<sha256>/original.pdf
<data>/derived/<sha256>/cover.webp
<data>/derived/<sha256>/text.json
```

解析/封面/文字提取在 Worker 内完成；第一页封面最长边 512，限制输出像素；文档最多 5000 页，文字提取最多 200 万字符并记录截断。不执行 PDF 脚本、不访问 PDF 中外链、不解密密码文档。损坏/加密/尺寸超限文档失败并显示原因。服务重新启动后恢复 queued/processing 任务，未完成上传标记失败；已入库书目不重建。处理超时终止 Worker 并保留可重试原件。

## 文件责任与提交边界

- `library-contract.ts`：共享 JSON 契约。
- `server/store.ts`：SQLite 和版本/任务状态事务。
- `server/library.ts`：磁盘资源、上传、串行 Worker 队列、重启恢复。
- `server/pdf-worker.ts`：真实 PDF 解析、封面、文字提取。
- `server/http.ts`：API 路由、同源边界和 Range 文件响应。
- `server/main.ts`：本机监听、开发中间件、生产静态文件、关闭。
- `library-client.ts`：同源 JSON API、令牌与二进制上传。
- `library-panel.ts` / `library-panel.css`：阅读目录、搜索/集合/分页及选择事件。
- `main.ts`：复用阅读入口，取消请求及场景/漫游输入交接。
- `reader.ts`：统一 URL 解析，支持同源 API 原件及缺省中性封面，不沿用上本书纹理。
- `exhibits.ts`：现有六件虚构展品数据；scene/picking/walk-mode 使用该唯一数据源。
- `admin.html` / `admin.ts` / `admin.css`：独立管理页面。
- `vite.config.ts`、`package.json`、`tsconfig.json`、`.gitignore`：主会话独占修改。
- `tests/library.test.ts`：真实 HTTP、隔离数据目录和 PDF 的消费者可见不变量。
- `README.md`、`docs/CORE.md`、`docs/DELIVERY.md`：新边界、操作、备份恢复及本次实际证据。

### Task 1：计划与契约

- [x] 保存本计划和共享类型；检查范围、路由、提交所有权没有矛盾。
- [x] 提交：`docs: plan the local private library and import workflow`（e6ad78a）。

### Task 2：持久化书库和 API

- [x] 先新增隔离目录 HTTP 测试，使用实际中文 PDF：批量成功/失败隔离、重复哈希、新版本失败保持旧版、重启持久化、搜索分页、Range 和外部 Origin 拒绝。
- [x] 运行最小缺失功能场景，确认 `/api/library` 尚不存在；然后实现上述 server 文件。
- [x] 主会话准备 Node 类型/Canvas 依赖、Node 24 引擎、启动脚本、Vite 双入口与后端类型检查。
- [x] 实际启动本机服务，通过 HTTP 导入 PDF、等待 ready、编辑和上架、读取 Range、重启后查询同一 ID。
- [x] 验证：`npm run typecheck && node --test tests/library.test.ts`；命令与浏览器实际运行均由主会话集中执行。
- [x] 补充可运行命令和存储说明，提交：`feat(library): add durable local PDF ingestion and library API`（1962100）。

### Task 3：目录与阅读解耦

- [x] 修改前用 LSP 获取 CATALOG 和 ReadingDocument 的全部引用，迁移所有调用者，不留旧别名/re-export。
- [x] 场景维持六展台；真实书库单独按 stable ID 查询，不再从 artifacts 数组取新书封面。
- [x] 新增分页“我的书库”面板，搜索、集合过滤、失败提示和管理入口；只在用户打开时请求 API。
- [x] 选书后关闭面板、清空漫游输入、复用动态 reader，恢复关闭前相机及焦点；防止迟到请求打开旧书。
- [x] 实际浏览器先验证当前无法读导入书，再验证导入书第一页/翻页、关闭释放、草稿隐藏、搜索结果替换和窄屏。
- [x] 补充使用文档，提交：`feat(reader): browse and read private books independently of scene slots`（eb63419）。

### Task 4：基本管理流程

- [x] 新增可访问的独立管理页面，以共享契约和 library-client 操作真实 API，不建假数据或调试全局对象。
- [x] 多文件选择逐个上传，每项显示状态；后台处理的任务页定期刷新，页面隐藏时停止轮询。
- [x] 编辑标题/作者/语言/分类/集合/描述/来源/许可，上架和下架，显示页数、文件大小、版本及哈希；可预览草稿。
- [x] 提供失败任务重试、重复书目入口和上传新版本；在处理旧任务的同时仍可管理已存在书籍。
- [x] 浏览器实际验证单本/批量、失败、编辑、集合、上架/下架、预览、新版本和刷新保持；移动端检查布局。
- [x] 补充操作文档，提交：`feat(admin): add PDF import and personal library management`（3a3aec6）。

### Task 5：端到端与运维交付

- [x] 独立安全/质量审查真实上传、路径边界、事务、Range、状态和页面生命周期；修复有证据的消费者可见问题。
- [x] 运行类型检查、生产构建、后端测试和既有 Python 浏览器回归；不把历史 315 项冒充本次结果。
- [x] 使用实际生产服务器和隔离数据目录验证全流程、重启、窄屏，保存实际证据于 ignored captures。
- [x] 文档说明：`npm run dev`、`npm run build && npm start`、数据目录更换、关闭服务后整体备份和恢复；不许复制运行中的 SQLite 主文件冒充完整备份。
- [x] 更新 CORE 的静态首版限制，保留许可和无分享边界，记录本次验证与未测物理设备限制。
- [x] 提交：`fix(library): harden recovery and verify private workflows`；临时服务和 smoke 文件已由创建者清理。

## 完成标准

通过管理页批量导入至少两份不同 PDF 和一份坏文件；成功文件可编辑、归集合、上架后从主场景书库直接打开真实 PDF 并翻页；坏文件有原因且不阻塞后续文件；重复文件不重复入库；下架后阅读目录不显示但管理页保留；失败的新版本不影响原件；服务重启后 ID/元数据/原件仍在；无需修改前端源码或重新构建；每个 task 有自己的 commit。现有典藏、漫游、音乐和 PDF 缓存契约不回退。
