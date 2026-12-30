# Typst 笔记 · SiYuan Typst 插件

在思源笔记里用 [Typst](https://typst.app) 书写和排版。Typst 源码保存在思源的自定义块中：桌面端优先调用本地安装的 Typst CLI，获得完整的包、字体与 CLI 行为；未安装时自动回退到随插件打包的 WebAssembly 编译器。可选的 TinyMist 语言服务还在工作台中提供诊断、补全、Hover 文档、签名提示和语义高亮。排版结果原地显示为多页版面，需要长时间写作时可以在全屏工作台里编辑、实时预览并导出 PDF。

> 当前版本：0.7.1。更新记录见 [CHANGELOG.md](CHANGELOG.md)。

![Typst 工作台](screenshots/studio.png)

## 功能

- **块级嵌入**：通过工具栏、顶栏菜单、斜杠命令或命令面板插入 Typst 块。块内是 Typst 源码，渲染结果是真正的多页版面，不是图片。
- **桌面端优先本地 Typst**：自动查找 `typst` 可执行文件，使用完整 CLI（`@preview` 包、系统字体、当前 CLI 版本与行为）；找不到时回退内置 WebAssembly，浏览器中始终使用 WebAssembly。
- **源码仍是思源内容**：Typst 源码保存在自定义块中，参与思源的全文搜索、同步、历史与导出；不是插件私有数据库。
- **整篇 Typst 文档**：一键新建 Typst 文档，文档树中像普通笔记一样组织；打开文档即可看到排版结果，点“编辑”进入工作台。
- **灵活保存位置**：新建文档时可选择笔记本内的任意层级目录，并可设置默认保存目录。
- **工作台**：CodeMirror 6 编辑器、实时 SVG 预览、自动保存、可拖动分栏、缩放、错误行列定位。快捷键 `Ctrl/⌘ + S` 立即保存。
- **TinyMist 智能编辑**：桌面端可选的 TinyMist LSP 提供语义高亮、行内诊断、补全、Hover 文档和签名提示；未启用时保留内置 Typst 语法高亮。
- **参考文献与块引用**：支持 `((块ID "锚文本"))` 思源块引用，并可在工作台编辑 BibTeX 文献；本地 Typst 与 WebAssembly 均可编译引用和参考文献。
- **导出 PDF**：本地 Typst 或内置编译器直接生成 PDF，中文、数学公式与代码块都包含在内；导出后在浏览器/桌面端下载。
- **离线回退**：未安装本地 Typst 时，编译器和字体随插件打包，不依赖 CDN 或网络；本地 Typst 由你自行安装，首次拉取 `@preview` 包时需要网络。
- **中文优先**：内置 Noto Sans SC 可变字体（粗细与斜体可用）、Libertinus Serif（Typst 默认西文衬线）、New Computer Modern Math（数学）、DejaVu Sans Mono（代码）。
- **编译缓存**：相同源码命中缓存；错误诊断直接显示在块和工作台里，点击可跳到对应行。

![文档中的 Typst 块](screenshots/block.png)

## 安装

### 从压缩包安装

1. 取得 `siyuan-typst-notes.zip`（或构建产物 `dist/`）。
2. 解压到工作空间的插件目录，确保 `plugin.json` 位于：

   ```text
   <工作空间>/data/plugins/siyuan-typst-notes/plugin.json
   ```

3. 打开思源 → 设置 → 集市 → 已下载，启用 **Typst 笔记**，然后刷新界面。
4. 顶栏出现蓝色 `T` 图标即安装成功。

> 从旧版 `siyuan-typst` 升级：插件启动时会自动把旧块的 `;;;siyuan-typst/typst` 前缀迁移为 `;;;siyuan-typst-notes/typst`，并尝试迁移旧设置。旧的工作台页签会尽量恢复。

### 从源码构建

```bash
npm install
npm run build       # 生成 dist/ 和 siyuan-typst-notes.zip
```

构建需要 Node.js 22+。`npm run sync-assets` 会把 wasm 与字体复制到 `public/`；中文字体默认取 `assets/fonts/NotoSansSC-VF.ttf`。

### 安装本地 Typst（推荐，仅桌面端）

本地 Typst 支持完整功能，包括 `@preview/...` 包、系统字体和 CLI 的真实行为。

- Windows：`winget install --id Typst.Typst`
- macOS：`brew install typst`
- 任意平台（Cargo）：`cargo install --locked typst-cli`

安装后插件会自动检测。也可以在 **设置 → 编译引擎** 中手动选择 **本地 Typst CLI**，或在 **Typst 可执行文件** 中填写完整路径（例如 `C:\Users\you\AppData\Local\Microsoft\WinGet\Links\typst.exe`），然后点 **检测** 查看结果。

### 安装 TinyMist（可选，仅桌面端）

[TinyMist](https://github.com/Myriad-Dreamin/tinymist) 是工作台智能编辑使用的 Typst 语言服务器。请从[官方 Releases](https://github.com/Myriad-Dreamin/tinymist/releases)下载对应平台版本，将 `tinymist`（Windows 为 `tinymist.exe`）加入 `PATH`，然后在插件设置中启用 **TinyMist 语言服务**。

如果自动检测没有找到，请在 **TinyMist 可执行文件** 中填写完整路径并点击 **检测**。工作台底部会显示语言服务状态。TinyMist 仅桌面端可用；浏览器和移动端继续使用内置语法高亮。

### 保存到笔记本

Typst 文档就是普通思源文档，保存在你选择的 **思源笔记本** 中。

- **设置 → 默认保存目录**：设置新建 Typst 文档的默认笔记本和内部目录。
- **新建 Typst 文档**：弹窗里可以选择笔记本及其任意层级子目录；选择根目录时直接创建在笔记本根下。
- 之后可以在思源文件树中移动、重命名或拖动到其他笔记本，和普通文档完全一样。
- 文档内容是单个 Typst 块，源码随文档保存、同步、搜索和历史记录。

> 当前版本以“文档 + Typst 块”为单位，不提供独立的磁盘项目目录，也不支持多文件 `#include` / `#import` 项目。本地 Typst CLI 仍支持包和系统字体。

工作台的 **保存** 按钮和自动保存都会直接写回当前块的源码，底部会显示“已保存 / 未保存 / 保存失败”。

## 使用

### 插入一个 Typst 块

在任意文档中：

- 点击顶栏 `T` → **插入 Typst 块**；
- 或使用编辑器工具栏的 `T` 按钮；
- 或在空行输入 `/typst` 选择 **Typst 文档块**；
- 或命令面板搜索“插入 Typst 块”。

插入后会生成一个空白 Typst 块，并自动打开工作台；不包含任何预置模板。

### 新建整篇 Typst 文档

顶栏 `T` → **新建 Typst 文档**，输入标题并选择保存目录。插件会在所选笔记本的根目录或子目录中创建文档，文档内容是单个 Typst 块；随后打开工作台。

### 工作台

- 左侧编辑 `main.typ`，右侧实时预览；拖动中间分隔条调整宽度。
- 停止输入约 0.5 秒后刷新预览，约 1.2 秒后自动写回思源块。
- `Ctrl/⌘ + S` 立即保存。
- 底部显示行数、字符数、编译耗时与页数。
- 编译错误显示在预览下方，点击错误行号跳到源码对应位置。
- 启用 TinyMist 后，编辑器还会显示语义高亮、补全、Hover 文档和签名提示；诊断显示在侧边栏中，可点击跳到源码位置。
- **导出 PDF** 生成 `文档标题.pdf` 并下载。

### 参考文献与块引用

在 Typst 源码中可以直接写思源块引用。输入 `((` 可以搜索并选择块，也可以直接填写完整语法：

```typst
参见 ((20260402153329-yantunq "目标块"))。
```

插件会在编译时解析块文本，并生成 `siyuan://blocks/...` 链接。思源块中保存的原始源码不会被改写。SVG 预览和 PDF 导出都会保留链接，点击预览中的链接即可在思源里打开目标块。

需要文献引用时，点击工作台工具栏的 **文献**，编辑并保存 BibTeX 条目，然后使用 Typst 的标准文献语法：

```typst
引用 @einstein1905。

#bibliography("references.bib", style: "ieee")
```

文献内容保存在块的 `custom-typst-bibliography` 属性中，本地 Typst、WebAssembly 和 TinyMist 都会使用它。

### 在文档里阅读

Typst 块在文档中直接显示排版结果。鼠标悬停可看到 **编辑 / PDF / 重新编译** 按钮；双击页面也可进入工作台。多页文档会按页纵向排列。

### 设置

顶栏 `T` → **设置**：

- **编译引擎**：自动（优先本地）/ 本地 Typst CLI / 内置 WebAssembly；
- **Typst 可执行文件**：留空自动查找，或填写完整路径；
- **TinyMist 语言服务 / TinyMist 可执行文件**：启用智能编辑并配置桌面端 LSP；
- **TinyMist 状态**：检测并显示版本与路径；
- **默认保存目录**：选择新建 Typst 文档的默认笔记本和内部目录；
- **本地 Typst 状态**：检测并显示版本与路径；
- 输入时自动编译、自动保存；
- **自动编译延迟 / 自动保存延迟**（毫秒）；
- **默认预览缩放**、**显示行号**；
- 编辑器字号、预览最大宽度；
- 清空本次会话的编译缓存；
- 查看内置字体说明。

## 限制

- **本地 Typst 仅桌面端可用**。浏览器和移动端只能使用内置 WebAssembly；WebAssembly 不支持 `@preview/...` 包和系统字体。
- **TinyMist 仅桌面端可用**。浏览器和移动端保留内置语法高亮。TinyMist 接收当前块源码的临时 `.typ` 镜像；本次集成尚未支持多文件工作区。
- 块引用会解析为文本和 `siyuan://blocks/...` 链接，但暂不进入思源反链面板。
- 当前以“一个思源文档 + 一个 Typst 块”为单位，**不支持多文件 `#include` / `#import` 项目**，也没有独立的磁盘项目目录。
- 内置 WebAssembly 首次加载需要约 25.7 MB 的 wasm 和 20 MB 字体；本地 Typst 会跳过这一步。插件解压后约 50 MB（保留离线回退）。
- 不支持思源发布服务（`disabledInPublish: true`）。
- Typst 源码中不能出现单独一行的 `;;;`：它是思源自定义块的边界标记，保存时会提示改写。
- 导出 PDF 走浏览器下载；暂不直接写入思源 assets。
- 本地编译会把源码写入系统临时目录并调用 `typst`；每次编译使用独立的 `--root`，完成后清理。

## 原理

```text
思源文档
└─ 自定义块 (data-info="siyuan-typst-notes/typst", data-content=Typst 源码)
   ├─ 引擎选择
   │  ├─ 本地 Typst CLI（桌面，优先）：临时 main.typ → typst compile → SVG/PDF
   │  └─ 内置 WASM（回退）：Worker + typst wasm → 每页 SVG
   ├─ TinyMist LSP（桌面，可选）：临时块源码 → 诊断 / 补全 / Hover / 语义令牌
   ├─ 块渲染器：SVG → <img> 原地显示
   └─ 工作台页签：CodeMirror 6 → 自动保存 updateBlock → 实时预览 / PDF
```

- **自定义块**：思源 3.8.3+ 的 `customBlockRenders` 接口，内容保存在块的 `data-content`，因此可被搜索、同步与历史记录。
- **本地引擎**：桌面端通过 SiYuan 的 Electron `window.require` 调用 `child_process.execFile`，把源码写入系统临时目录，运行 `typst compile --diagnostic-format short --root <临时目录> --font-path <插件字体> ...`，读取生成的 SVG 或 PDF，并解析短格式错误。支持 `@preview` 包和系统字体。
- **WASM 回退**：`@jsfi/typst-wasm`（Typst 0.15.1）在独立 ES module worker 中运行，不阻塞编辑器；浏览器和未安装本地 Typst 的机器使用它。
- **字体**：Noto Sans SC VF、Libertinus Serif、New Computer Modern Math、DejaVu Sans Mono，均随插件分发；本地引擎会额外使用系统字体。
- **编辑器**：CodeMirror 6 + 轻量 Typst StreamLanguage 回退高亮。检测到 TinyMist 时，一个常驻 `tinymist lsp` 进程通过 stdio 为已打开的工作台文档提供服务。

## 开发

```bash
npm install
npm run check          # TypeScript 类型检查
npm test               # 核心逻辑自动化测试
npm run sync-assets    # 同步 wasm / 字体 / 清单到 public/
npm run build          # 生产构建 + zip
npm run test:worker    # 用 Node worker 跑通同一份 typst-worker.js
npm run test:tinymist  # 可选的真实 LSP 冒烟测试；必要时设置 TINYMIST_PATH
```

开发时可以把 `dist/` 目录联接到思源插件目录（Windows 示例）：

```powershell
New-Item -ItemType Junction `
  -Path "$env:USERPROFILE\SiYuan\data\plugins\siyuan-typst-notes" `
  -Target "<repo>\dist"
```

重新构建后在思源“设置 → 集市 → 已下载”里重载插件，或刷新界面。

## 许可

- 插件代码：MIT。
- Typst 编译器与默认字体：见 `licenses/typst-wasm.txt`。
- Noto Sans SC：SIL Open Font License 1.1，见 `licenses/NotoSansSC.txt`。
