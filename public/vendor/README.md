# 第三方运行时组件、字体许可与源码

本文件与所链接的许可/源码是静态交付的一部分。部署时请保留它们；页面不会预加载源码压缩包，也不需要联网取得源码。核验日期：2026-09-16。

## 锁定的组件

| 组件 | 版本 / 权利 | 随站点提供的完整许可 |
| --- | --- | --- |
| Three.js | 0.180.0，MIT | [three-LICENSE.txt](three-LICENSE.txt) |
| postprocessing | 6.39.4，Zlib | [postprocessing-LICENSE.txt](postprocessing-LICENSE.txt) |
| PDF.js / pdfjs-dist | 6.3.289，Apache-2.0 | [PDF.js LICENSE](../pdfjs/LICENSE) |
| Adobe CMap 数据 | Adobe 1990–2009，BSD 风格条件 | [CMap LICENSE](../pdfjs/cmaps/LICENSE) |
| Foxit / PDFium 标准字体 | PDFium Authors，BSD 风格条件 | [LICENSE_FOXIT](../pdfjs/standard_fonts/LICENSE_FOXIT) |
| Liberation Sans 字体 | **1.07.4，GPLv2 + Liberation 字体例外，不是 OFL** | [完整字体许可与 GPLv2](../pdfjs/standard_fonts/LICENSE_LIBERATION) |
| JBIG2 WASM 及 PDF.js 包装 | PDFium/BSD + Apache-2.0 | [JBIG2](../pdfjs/wasm/LICENSE_JBIG2)、[PDF.js JBIG2](../pdfjs/wasm/LICENSE_PDFJS_JBIG2) |
| OpenJPEG WASM 及包装 | BSD-2-Clause | [OpenJPEG](../pdfjs/wasm/LICENSE_OPENJPEG)、[PDF.js OpenJPEG](../pdfjs/wasm/LICENSE_PDFJS_OPENJPEG) |
| qcms WASM 及包装 | MIT | [qcms](../pdfjs/wasm/LICENSE_QCMS)、[PDF.js qcms](../pdfjs/wasm/LICENSE_PDFJS_QCMS) |
| QuickJS 及 PDF.js QuickJS 胶合代码 | MIT | [QuickJS](quickjs-LICENSE.txt)、[Mozilla 包装](pdfjs-quickjs-LICENSE.txt) |

`pdfjs/` 中的运行时支持文件逐字复制自锁定的 npm 包，包括各自的许可。没有把不同版本的 worker、字体、CMap 混用；没有用新版字体的 OFL 声明替代旧版实际文件的 GPL 条款。字体文档嵌入例外与独立字体文件再分发是不同情况，因此字体源码也一同提供。QuickJS 支持文件随原包部署，许可依据 [PDF.js QuickJS 说明](https://github.com/mozilla/pdf.js/blob/master/external/quickjs/README.md)及其两个上游许可；本应用不创建脚本管理器、不加载 PDF action 脚本。

## Liberation 1.07.4 对应源码

- [原始 1.07.4 SFD 源码发行包](liberation-fonts-1.07.4-source.tar.gz)：2,937,949 bytes；SHA-256 `ad98b7498dc2992f7f0868f79b65ce4a720a3acdb63ab3f1f1cb6881117a5406`。
  - 一手来源：[项目官方发行目录](https://releases.pagure.org/liberation-fonts/liberation-fonts-1.07.4.tar.gz)，[项目说明](https://github.com/liberationfonts/liberation-1.7-fonts)。
  - 包含 FontForge `.sfd`、Makefile、导出脚本、COPYING、License.txt 及作者记录。实际 Sans SFD 内版本为 `1.07.4`。可按包内 README 使用 FontForge / make 构建；本项目未声称重建了官方发行的逐字节 TTF。
- [PDF.js 实际附带版本的完整可编辑 TTX 源码](pdfjs-liberation-ttx-source.tar.gz)：820,220 bytes；SHA-256 `7acdbc4886d3ffe233ec20de7660fe1a4e0106bba2e3e9e49bc2cb78df80224f`。
  - 实际运行时字体不是原始 TTF 发行包的逐字节副本，例如少了备用字形 `afii10066.alt1`。因此不仅提供一个版本号相似的上游链接：这个包保存了 **实际部署四个 Sans 变体**的完整可编辑轮廓、指令、字形顺序、度量、cmap、布局表和名称，以及 GPL/例外文本、原 TTF 哈希清单和重建脚本。
  - 使用 Python + fontTools，解压后运行 `python3 rebuild.py`。使用 fontTools 4.63.0 验证了四个文件的字形顺序、全部轮廓/提示指令、水平度量与 cmap 重建一致。**不声称文件字节相同**：编译工具可能重新排列表、填充和校验和。
  - 本项目只转换源码表示，部署的 TTF 仍是 `pdfjs-dist@6.3.289` 的未改动文件。日常 `npm ci` / build / test 不需要 FontForge 或 fontTools。

Copyright © 2007–2011 Red Hat, Inc. 及字体/源码中所列作者。请保留完整 GPLv2 与例外、署名及免责声明；修改字体时遵守原许可中的商标/改名条件，不暗示作者背书。

维护者在更新 PDF.js/字体后，必须重新核对实际版本、许可与源码，不能只更新包号而保留旧源码声明。`scripts/package-font-sources.py` 可重建并验证 TTX 包；`scripts/copy-pdf-assets.mjs` 只准备运行时支持文件。

## 内容与代码分开

《我喜欢看书》的作品/译文/插图遵循其 [CC BY 3.0 权利记录](../books/zh-0087_read.rights.md)，不套用本表的依赖许可。测试夹具为独立原创测试数据，不属于正式书库。音乐在取得具体作品和录音授权后单独登记，不从字体或依赖的许可推定。
