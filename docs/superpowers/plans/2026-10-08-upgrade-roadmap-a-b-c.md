# Stellar Library 阶段 A → B → C 升级计划

**Goal:** 把 `stellar-library` 从"程序化几何体 + 割裂弹窗 + 图片翻页壳"升级为一个视觉有质感、真实个人藏书直接融入 3D 空间、且日常可读的私人图书馆与阅读器.

**Architecture & Sequencing:** 保留现有稳定的本机 Node 24 + SQLite + 内容寻址后端(`server/`), 按 **A(质感与体验精修) → B(3D 美术资产升级) → C(实用阅读器)** 三个大阶段分 PR 交付. 每个 PR 独立可编译、可验证、可回滚.

---

## PR 列表与落地顺序

1. **PR-0 (前置修复):** 收尾当前工作区未提交的扇区改动并恢复全量类型检查与测试绿灯.
2. **PR-A1 (3D 空间接入真实藏书):** 用个人书库中已上架的真实书籍与封面动态驱动 3D 展台(保留无书时的默认展品回退), 消除"3D 空间"与"我的书库"两张皮.
3. **PR-A2 (阅读器实用体验与进度持久化):** 新增 SQLite 阅读进度与书签、PDF 目录大纲(TOC)、复用后端已提取文本实现书内搜索、去掉面向用户的缓存调试文案.
4. **PR-A3 (程序化 PBR 质感与实时阴影):** 为地板、金属、纸页、书架加入程序化法线/粗糙度贴图, 开启受控实时软阴影与环境光层次, 改善移动端 HUD 遮挡.
5. **PR-A4 (管理台体验升级):** 管理台支持拖拽上传、带封面缩略图的书籍网格视图、书籍删除与批量集合整理.
6. **PR-B1 (精选 glTF 资产管线与环境光):** 接入 `GLTFLoader` + `DRACOLoader` 与同源本地 HDR/PMREM 贴图管线, 建立资产体积、面数、许可清单与回退机制.
7. **PR-B2 (角色与关键陈设替换):** 用低模骨骼动画角色替换圆柱方块小人(玩家 + 6 NPC, 支持待机/行走混合动画), 升级阅览桌台灯与展台结构细节.
8. **PR-C1 (PDF 透明文本层与划词高亮/批注):** 在阅读器中叠加可选中、可复制的 PDF 文本层, 新增高亮与笔记持久化(`annotations` 表), 保留 3D 翻页与清晰阅读两种模式切换.
9. **PR-C2 (跨书全文检索):** 基于后端已提取的 `derived/` 页面文本建 SQLite FTS5 索引, 在书库面板与阅读器中支持关键词搜书并直达对应页码.
10. **PR-C3 (EPUB 支持):** 后端增加 EPUB 导入、封面提取、章节解析与存储, 前端接入统一的阅读器外壳支持流式排版、字号/主题与进度同步.

---

## 依赖关系与文件边界

```text
main
 └─ PR-0 (characters.ts, exhibits.ts, scene.ts, main.ts)
     ├─ PR-A1 (exhibits.ts, scene.ts, main.ts, library-client.ts, index.html)
     │   └─ PR-A3 (scene.ts, main.ts, style.css, rigs/post-stack.ts, procedural-textures.ts)
     │       └─ PR-B1 (assets-loader.ts, scene.ts, rigs/post-stack.ts, public/assets/*, vite.config.ts)
     │           └─ PR-B2 (characters.ts, scene.ts, walk-mode.ts, public/assets/models/*)
     ├─ PR-A2 (library-contract.ts, server/store.ts, server/library.ts, server/http.ts, library-client.ts, reader.ts, pdf-pages.ts, index.html, style.css)
     │   ├─ PR-C1 (reader.ts, pdf-pages.ts, reader-text-layer.ts, library-contract.ts, server/store.ts, server/library.ts, server/http.ts, library-client.ts, style.css)
     │   │   └─ PR-C3 (library-contract.ts, server/epub-worker.ts, server/library.ts, server/store.ts, server/http.ts, reader-epub.ts, reader.ts, admin.ts)
     │   └─ PR-C2 (server/store.ts, server/library.ts, server/http.ts, library-contract.ts, library-client.ts, library-panel.ts)
     └─ PR-A4 (admin.html, admin.css, admin.ts, server/store.ts, server/library.ts, server/http.ts, library-contract.ts, library-client.ts)
```

并行说明:
- **PR-0** 是阻塞第一步, 必须先合入, 修复 `main.ts:44` 类型错误并固化工作区扇区改动.
- **PR-A1**、**PR-A2**、**PR-A4** 在 `PR-0` 后可各自开独立 worktree 并行, 其中 `PR-A2` 与 `PR-A4` 均改 `server/store.ts` 与 `library-contract.ts`, 合并时需按顺序 rebase.
- **PR-B1 → PR-B2** 串行, 依赖 `PR-A3` 的光照与阴影基线.
- **PR-C1** 与 **PR-C2** 在 `PR-A2` 后可并行; **PR-C3** 依赖 `PR-C1` 确立的统一阅读器外壳接口.

---

## 交互审批门禁 (Review-Gated PRs)

以下 PR 改变了核心视觉或交互流程, 完成后需展示真实截图/演示并等操作者确认后再合并:
- **PR-A1** (3D 展台改为展示真实个人藏书与封面)
- **PR-A2** (阅读器 UI 精简、目录抽屉、进度恢复)
- **PR-A3** (整体光影材质与移动端布局)
- **PR-A4** (管理台卡片化与删除交互)
- **PR-B2** (新角色模型与动画替换方块小人)
- **PR-C1** (3D 翻页 / 纯净选字阅读模式切换与划线批注)
- **PR-C3** (EPUB 流式阅读界面)

---

## 分 PR 清单

### PR-0 · 收尾工作区扇区改动并恢复绿灯

- [ ] **依赖:** `main` (`5c2fdaa`)
- [ ] **文件边界:** `main.ts`, `characters.ts`, `exhibits.ts`, `scene.ts`, `viewer-contract.ts`, `tests/check_scene.py`
- [ ] **唯一变更:** 补齐 `main.ts:44` 向 `createCharacters` 传递展品 `y` 坐标, 把 `scene.selectSector` 接到漫游/视角切换流程或明确清理未接线状态, 确保 `exhibits.ts`、`scene.ts`、`characters.ts` 三处扇区坐标契约一致.
- [ ] **可见结果:** 四层观景环上的两件典藏有正确碰撞体和近距离 `E` 交互, 地面与四层不再互相误触发.
- [ ] **验证 (Unit):** `npm run typecheck` 通过; `npm run test:library` 13/13 通过.
- [ ] **验证 (Live):** 启动 `npm run dev`, 进入漫游切换至"观景环 · 04", 走到 `A-003` / `A-006` 旁触发 `E` 打开详情并验证返回位置不穿模; 运行 `npm test` 通过.
- [ ] **验证 (Perf):** 指标为 `overview`/`atrium`/`gallery`/`zenith` 四视角 draw calls; 探针为 `tests/check_scene.py` 现有断言; 基线为当前门限 `<= 140` draw calls; 任一视角超过 `140` 即失败.

---

### PR-A1 · 3D 展台接入真实个人藏书 (Review-Gated)

- [ ] **依赖:** `PR-0`
- [ ] **文件边界:** `exhibits.ts`, `scene.ts`, `main.ts`, `library-client.ts`, `index.html`, `style.css`, `tests/check_scene.py`
- [ ] **唯一变更:** 新增 `SceneDisplaySlot` 数据契约. 启动连接本机书库后, 拉取最近上架的真实藏书(最多 6 本对应当前 6 展台, 或按集合映射 3 个扇区), 把真实书封面(`/api/books/:id/cover`)渲染为展台 3D 书籍封面纹理, 点击展台或侧栏直接进入详情并一键阅读真实 PDF; 无个人藏书或静态预览模式时自动回退至原有 6 件虚构展品.
- [ ] **可见结果:** 导入并上架自己的 PDF 后, 回到 3D 图书馆立刻能看到自己的书浮在展台上, 走近按 `E` 或鼠标点选直接翻开阅读.
- [ ] **验证 (Unit):** `npm run typecheck`, `npm run test:library`, 静态预览(`npm run preview`)回退逻辑测试.
- [ ] **验证 (Live):** 临时 `STELLAR_DATA_DIR` 启动本机服务, 导入并上架 2 本测试 PDF, 刷新主场景检查展台封面像素非默认占位纹理, 点击展台进入详情并成功打开真实 PDF.
- [ ] **验证 (Perf):** 指标为加载 6 张个人封面后的 `renderer.info.memory.textures` 增量与 `overview` draw calls; 探针为 `window.__viewer.getState()`; 基线为 `PR-0` 测得的纹理数与 `<= 140` draw calls; 纹理泄漏(重复刷新/关闭详情后未释放)或 draw calls `> 145` 即失败.

---

### PR-A2 · 阅读器实用体验与阅读进度持久化 (Review-Gated)

- [ ] **依赖:** `PR-0`
- [ ] **文件边界:** `library-contract.ts`, `server/store.ts`, `server/library.ts`, `server/http.ts`, `library-client.ts`, `reader.ts`, `pdf-pages.ts`, `index.html`, `style.css`, `tests/library.test.ts`, `tests/check_scene.py`
- [ ] **唯一变更:**
  1. SQLite 新增 `reading_state(book_id, page, layout, zoom, updated_at)` 与 `bookmarks(id, book_id, page, label, created_at)` 表及 `GET/PUT /api/books/:id/reading`、`POST/DELETE /api/books/:id/bookmarks` API.
  2. 新增 `GET /api/books/:id/search?q=...` 复用 `derived/` 已提取的按页文本返回命中页码与上下文摘录.
  3. 前端阅读器接入: 打开自动恢复上次页码/版面、PDF 原生目录大纲(Outline)侧抽屉、书签开关、书内关键词搜索跳转; 把 `页面缓存 6/6 · 10.4/48 MiB RGBA` 移出主 UI(保留 `data-*` 属性供测试检查).
- [ ] **可见结果:** 关掉书再打开回到上次那页, 可以开目录跳章节、打书签、在书内搜字, 底部工具栏清爽不再像调试器.
- [ ] **验证 (Unit):** `tests/library.test.ts` 新增进度读写、书签增删、书内搜索(含中文与特殊字符转义)用例; `npm run typecheck`.
- [ ] **验证 (Live):** 打开 10 页测试 PDF 翻至第 6 页并加书签, 刷新页面重开验证自动落在第 6 页且书签存在; 搜索中文关键词并点击结果跳到目标页.
- [ ] **验证 (Perf):** 指标为单本 500 页文本书内搜索 API 耗时与阅读器静态帧绘制数; 探针为 `performance.now()` + `window.__viewer.getState().frames`; 基线为 `PR-0` 静态阅读 0 额外帧; 搜索 `> 200ms` 或静止阅读时持续重绘即失败.

---

### PR-A3 · 程序化 PBR 材质、实时软阴影与移动端布局精修 (Review-Gated)

- [ ] **依赖:** `PR-A1`
- [ ] **文件边界:** `procedural-textures.ts`(新建), `scene.ts`, `main.ts`, `rigs/post-stack.ts`, `style.css`, `tests/check_scene.py`
- [ ] **唯一变更:**
  1. 新增无外部依赖的程序化纹理生成器(`procedural-textures.ts`), 为地板石材、拉丝暗金属、黄铜饰条、装帧布面生成可平铺的 `roughnessMap` / `bumpMap` 与细微色彩变化.
  2. 开启 `PCFSoftShadowMap`, 仅对关键光源(主方向光)与地面/展台/人物开启投射与接收阴影, 控制 shadow map 尺寸为 `1024x1024` 且按需更新.
  3. 优化展品封面 2D Canvas 排版层次与字重; 修复移动端(`<= 540px`)标题/视口说明/典藏列表与 3D 主体严重重叠的问题(默认折叠介绍与典藏抽屉, 把画面中央留给 3D 场景).
- [ ] **可见结果:** 地板和金属有真实反光颗粒感, 人物与展台有清晰落地阴影, 手机首屏不再被大块文字挡住图书馆主体.
- [ ] **验证 (Unit):** `npm run typecheck`, `npm run build`.
- [ ] **验证 (Live):** 桌面 `1440x900` 与移动 `390x844` 截图对比 `captures/checks/overview.png`、`walk-player.png`、`archive-compact.png`, 确认地面出现阴影、材质有纹理细节、移动端画布中央无重叠遮挡; 运行 `npm test` 通过.
- [ ] **验证 (Perf):** 指标为 `overview` 与 `walk-player` 连续 60 帧渲染中位帧耗时(ms)与 draw calls; 探针为 Playwright `requestAnimationFrame` 采样脚本 + `renderer.info.render.calls`; 基线为 `PR-A1` 在本机测得的中位帧耗时与 draw calls; 帧耗时回归 `> 30%`(或超过 `16.7ms`)或 draw calls `> 160` 即失败.

---

### PR-A4 · 本机书库管理台体验升级 (Review-Gated)

- [ ] **依赖:** `PR-0`
- [ ] **文件边界:** `admin.html`, `admin.css`, `admin.ts`, `library-contract.ts`, `library-client.ts`, `server/store.ts`, `server/library.ts`, `server/http.ts`, `tests/library.test.ts`
- [ ] **唯一变更:**
  1. 后端新增 `DELETE /api/books/:id`(事务删书目、版本记录、关联派生文件, 若原件无其他引用则安全清理)及批量更新集合端点 `POST /api/books/batch`.
  2. 前端管理台新增拖拽上传热区、带封面缩略图的书籍卡片网格视图(可与列表切换)、多选批量改集合/上下架、二次确认删除书籍; 将"导入任务"折叠为可展开侧栏/标签页, 避免长页堆叠.
- [ ] **可见结果:** 拖入 PDF 文件直接开始上传, 书目一目了然显示封面, 可删除废书和批量整理集合.
- [ ] **验证 (Unit):** `tests/library.test.ts` 新增删除书籍(含共享原件引用计数安全校验与孤立文件清理)、批量集合更新用例; `npm run typecheck`.
- [ ] **验证 (Live):** 在 `/admin.html` 触发拖拽上传 2 本 PDF, 验证封面卡片显示、批量设置集合生效、删除其中一本后列表与磁盘状态一致.
- [ ] **验证 (Perf):** 指标为 100 本书籍分页渲染首屏时间; 探针为 Playwright 计时; 基线为 `PR-0` 管理台 12 本/页渲染耗时; 单页渲染 `> 150ms` 或图片未启用 `loading="lazy"` 即失败.

---

### PR-B1 · 精选 glTF 资产管线与本地 HDR 环境光

- [ ] **依赖:** `PR-A3`
- [ ] **文件边界:** `assets-loader.ts`(新建), `scene.ts`, `rigs/post-stack.ts`, `public/assets/RIGHTS.md`(新建), `public/assets/env/*`, `vite.config.ts`, `package.json`, `tests/check_scene.py`
- [ ] **唯一变更:**
  1. 封装同源本地 `GLTFLoader` + `DRACOLoader`(WASM 解码器随 `public/vendor/` 本地分发, 不连外网)和 `RGBELoader` / `PMREMGenerator` 环境贴图加载器, 加载失败时自动降级回 `RoomEnvironment` 和程序化几何体.
  2. 选定并审核 1 张低体积(< 500 KB) CC0/MIT 室内/星穹 HDRI 或自烘焙 `.hdr` 环境贴图, 写入 `public/assets/RIGHTS.md` 记录来源、哈希与协议.
- [ ] **可见结果:** 金属、玻璃、黄铜在星夜与暖光模式下的反射明显更真实, 离线与子路径构建下零外部网络请求.
- [ ] **验证 (Unit):** `npm run typecheck`, `npm run build`, 子路径 `npm run build -- --base=/archive/` 通过.
- [ ] **验证 (Live):** 启动预览并在无外网/阻断外域请求条件下验证环境贴图加载成功; 模拟贴图 404 验证平滑降级回 `RoomEnvironment` 不白屏不报错.
- [ ] **验证 (Perf):** 指标为首屏可用时间(至 `window.__sceneReady`)与首屏总传输体积; 探针为 Playwright Performance Timing + Network Transfer; 基线为 `PR-A3` 实测首屏时间与体积; 首屏阻塞增加 `> 400ms` 或新增资产总传输 `> 1.5 MiB` 即失败.

---

### PR-B2 · 低模骨骼动画角色与关键近景陈设替换 (Review-Gated)

- [ ] **依赖:** `PR-B1`
- [ ] **文件边界:** `characters.ts`, `scene.ts`, `walk-mode.ts`, `public/assets/models/*`, `public/assets/RIGHTS.md`, `tests/check_scene.py`
- [ ] **唯一变更:**
  1. 引入 1 套 CC0/MIT 授权的低模人形 `.glb` 骨骼资产(含 `Idle` 与 `Walk` 动画片段, 单模型 `< 600 KB`, `< 5K` 三角面), 用 `SkeletonUtils.clone` 与材质配色变体驱动玩家和 6 名 NPC, 根据真实位移速度平滑混合待机/行走动画, 去掉头顶发光长条(保留柔和地面选中光圈).
  2. 用精细低模资产替换近景最显眼的 2 类陈设: 阅览平台书桌台灯椅组与典藏展台底座, 保留加载失败回退到原程序化模型.
- [ ] **可见结果:** 第三人称漫游不再是圆柱方块小人, 玩家和访客有自然摆臂迈步动画, 近景阅览区和展台有清晰建筑细部.
- [ ] **验证 (Unit):** `npm run typecheck`, `npm run build`, 全部资产权利记录核对.
- [ ] **验证 (Live):** 进入漫游模式检查玩家待机与移动动画平滑切换, 观察 6 名 NPC 自主行走与停留动作, 确认暂停/reduced-motion 时动画定格且单帧像素稳定; 对比 `walk-player.png` 截图.
- [ ] **验证 (Perf):** 指标为漫游视角帧耗时(ms)、draw calls 与总三角面数(`renderer.info.render.triangles`); 探针为 Playwright 60 帧采样 + `renderer.info`; 基线为 `PR-B1` 实测值; draw calls `> 180`、漫游中位帧耗时 `> 16.7ms` 或总新增三角面 `> 80K` 即失败.

---

### PR-C1 · PDF 透明文本层、纯净/3D 阅读模式切换与划线批注 (Review-Gated)

- [ ] **依赖:** `PR-A2`
- [ ] **文件边界:** `reader.ts`, `reader-text-layer.ts`(新建), `pdf-pages.ts`, `library-contract.ts`, `library-client.ts`, `server/store.ts`, `server/library.ts`, `server/http.ts`, `index.html`, `style.css`, `tests/library.test.ts`, `tests/check_scene.py`
- [ ] **唯一变更:**
  1. SQLite 新增 `annotations(id, book_id, page, rects_json, quote, note, color, created_at, updated_at)` 表及 CRUD API.
  2. 阅读器拆出"3D 沉浸翻页"与"精读模式(高清 Canvas + PDF.js 官方 `TextLayer` 透明选字层)"两种视图, 共享页码/缩放/目录/书签状态; 精读模式支持鼠标划词复制、添加多色高亮与批注笔记, 并以侧边笔记列表回跳.
- [ ] **可见结果:** 既保留星际图书馆的 3D 翻页仪式感, 需要认真看书时一键切精读模式就能正常划词复制、高亮和记笔记.
- [ ] **验证 (Unit):** `tests/library.test.ts` 新增批注增删改查用例; `npm run typecheck`.
- [ ] **验证 (Live):** 打开真实中文 PDF 切换精读模式, 通过 Playwright 选中文本验证 `window.getSelection().toString()` 非空, 创建一条高亮批注后刷新重开验证高亮仍在对应位置.
- [ ] **验证 (Perf):** 指标为单页渲染 + TextLayer 构建耗时与翻页内存峰值; 探针为 `performance.now()` + `reader.dataset.peakBytes`; 基线为 `PR-A2` 48 MiB 预算; 单页 TextLayer 构建 `> 120ms` 或内存突破 48 MiB 预算即失败.

---

### PR-C2 · 跨书全文检索 (SQLite FTS5)

- [ ] **依赖:** `PR-A2`
- [ ] **文件边界:** `server/store.ts`, `server/library.ts`, `server/http.ts`, `library-contract.ts`, `library-client.ts`, `library-panel.ts`, `library-panel.css`, `tests/library.test.ts`
- [ ] **唯一变更:**
  1. 在 SQLite 中建立基于页面文本的 FTS5 索引表(`book_pages_fts`, `trigram` 分词以原生支持中文子串), 导入/替换版本/删除书籍时事务同步更新, 启动时为已有历史书补建索引.
  2. 新增 `GET /api/search?q=...` 返回命中的书籍、页码与高亮片段; 在"我的书库"弹窗新增"搜书名 / 搜正文"切换, 点击正文命中条目直接打开该书并跳到对应页码.
- [ ] **可见结果:** 忘记某段话在哪本书里时, 直接在"我的书库"搜正文关键词即可一步跳到那本书的那一页.
- [ ] **验证 (Unit):** `tests/library.test.ts` 新增中英文跨书全文检索、版本替换后旧文本消失、删书后索引同步清理、已有历史数据启动补建索引测试.
- [ ] **验证 (Live):** 导入 3 本包含不同关键词的 PDF, 在主场景"我的书库"切正文搜索, 点击命中项验证直接打开阅读器并落到准确页码.
- [ ] **验证 (Perf):** 指标为 2,000 页合成语料库下 FTS5 查询耗时与索引写入耗时; 探针为 `node --test` 基准测试; 基线为当前仅标题 `LIKE` 查询; 2,000 页语料单次查询 `> 100ms` 即失败.

---

### PR-C3 · EPUB 导入与流式阅读支持 (Review-Gated)

- [ ] **依赖:** `PR-C1`
- [ ] **文件边界:** `package.json`, `library-contract.ts`, `server/epub-worker.ts`(新建), `server/library.ts`, `server/store.ts`, `server/http.ts`, `reader-epub.ts`(新建), `reader.ts`, `admin.html`, `admin.ts`, `library-panel.ts`, `tests/library.test.ts`, `tests/check_scene.py`
- [ ] **唯一变更:**
  1. `versions` 表增加 `format TEXT NOT NULL DEFAULT 'pdf' CHECK (format IN ('pdf', 'epub'))`, 后端新增 EPUB 解析 Worker(解压白名单校验防 Zip Slip、提取 OPF 元数据/封面/目录/纯文本入库并写入 FTS5).
  2. 前端接入轻量化开源 EPUB 渲染器(`foliate-js` 或 `epubjs`, 开工前用原型确认中文排布与 CSP 安全性), 在统一阅读器外壳中支持章节目录、字号/行距/护眼主题切换、阅读进度(CFI/章节位置)与划词批注持久化.
- [ ] **可见结果:** 管理台可以直接拖入 `.epub` 电子书, 在个人书库和 3D 展台展示封面, 打开后以舒适的流式排版阅读并保留进度与笔记.
- [ ] **验证 (Unit):** `tests/library.test.ts` 新增合法 EPUB 导入、损坏/路径穿越 ZIP 拒绝、EPUB 正文进入 FTS5 搜索、进度与批注读写测试.
- [ ] **验证 (Live):** 导入 1 本中文 CC 许可 EPUB 测试夹具, 在场景与书库中打开验证章节跳转、字号调整、刷新恢复阅读位置、全文检索命中.
- [ ] **验证 (Perf):** 指标为 2 MiB EPUB 导入处理时间与章节切换渲染耗时; 探针为 Worker 计时 + Playwright 切章计时; 基线为 PDF 单本导入超时上限(2 min); 2 MiB EPUB 导入 `> 10s` 或切章 `> 150ms` 即失败.

---

## 尚未验证与开工前待确认项

1. **阶段 B 资产来源选择:** PR-B1 / PR-B2 的 `.glb` 模型与 `.hdr` 环境贴图需在开工前用最小原型验证许可(CC0/MIT)、风格契合度(暗青星穹 + 黄铜)与体积预算, 避免盲目引入大文件.
2. **阶段 C 的 EPUB 渲染库选型:** `foliate-js` 与 `epubjs` 对中文排版、阴影 DOM / iframe 隔离和批注坐标的支持差异, 在进入 PR-C3 前应先做 1 个最小原型对比验证.
3. **当前基线性能数:** 各阶段 perf 门禁的具体 trunk 数值基线(如当前中位帧耗时、纹理数、首屏传输体积)将在执行 `PR-0` 绿灯后首次实测记录并锁定.
4. **未跟踪文件处理:** 根目录下的 `reader-engine-research.md` 保持不动, 本计划不删除也不自动提交它.
