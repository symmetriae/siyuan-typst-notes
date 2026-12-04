# Typst 笔记 · SiYuan Typst 插件

在思源笔记里用 [Typst](https://typst.app) 书写和排版。Typst 源码保存在思源的自定义块中：桌面端优先调用本地安装的 Typst CLI，获得完整的包、字体与 CLI 行为；未安装时自动回退到随插件打包的 WebAssembly 编译器。排版结果原地显示为多页版面，需要长时间写作时可以在全屏工作台里编辑、实时预览并导出 PDF。

![Typst 工作台](screenshots/studio.png)

## 功能

- **块级嵌入**：通过工具栏、顶栏菜单、斜杠命令或命令面板插入 Typst 块。块内是 Typst 源码，渲染结果是真正的多页版面，不是图片。
- **桌面端优先本地 Typst**：自动查找 `typst` 可执行文件，使用完整 CLI（`@preview` 包、系统字体、当前 CLI 版本与行为）；找不到时回退内置 WebAssembly，浏览器中始终使用 WebAssembly。
- **源码仍是思源内容**：Typst 源码保存在自定义块中，参与思源的全文搜索、同步、历史与导出；不是插件私有数据库。
- **整篇 Typst 文档**：一键新建 Typst 文档，文档树中像普通笔记一样组织；打开文档即可看到排版结果，点“编辑”进入工作台。
- **工作台**：CodeMirror 6 编辑器、实时 SVG 预览、自动保存、可拖动分栏、缩放、错误行列定位。快捷键 `Ctrl/⌘ + S` 立即保存。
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

### 保存 Typst 项目（桌面端）

默认本地编译使用系统临时目录，编译后即删除。要保留项目、使用多文件 include 或图片：

1. **设置 → 项目保存位置** → **选择文件夹**（或点 **默认位置**）。
2. **新建 Typst 文档**时也可以直接指定该文档的项目位置；工作台的文件夹按钮里可随时 **选择项目位置 / 恢复全局位置**。
3. 每个 Typst 块会在该目录下创建 `<文档标题>-<块ID>/` 文件夹，并写入 `main.typ`。
3. 把 `chapter.typ`、`fig.png` 等文件放进同一个文件夹，就可以正常使用：

   ```typst
   #include "chapter.typ"
   #import "utils.typ": helper
   #image("fig.png")
   ```

4. 工作台顶部会出现文件夹按钮，点击可直接打开项目目录。

`main.typ` 是思源块源码的镜像：每次保存或本地编译都会覆盖它。**以思源块中的源码为准**；直接编辑 `main.typ` 的内容会在下次保存时被覆盖，但同目录下的其他文件会保留。

## 使用

### 插入一个 Typst 块

在任意文档中：

- 点击顶栏 `T` → **插入 Typst 块**；
- 或使用编辑器工具栏的 `T` 按钮；
- 或在空行输入 `/typst` 选择 **Typst 文档块**；
- 或命令面板搜索“插入 Typst 块”。

插入后会生成一个带示例内容的块，并自动打开工作台。

### 新建整篇 Typst 文档

顶栏 `T` → **新建 Typst 文档**，输入标题。插件会在当前笔记本的 `/Typst/` 下创建文档，文档内容是单个 Typst 块；随后打开工作台。

### 工作台

- 左侧编辑 `main.typ`，右侧实时预览；拖动中间分隔条调整宽度。
- 停止输入约 0.5 秒后刷新预览，约 1.2 秒后自动写回思源块。
- `Ctrl/⌘ + S` 立即保存。
- 底部显示行数、字符数、编译耗时与页数。
- 编译错误显示在预览下方，点击错误行号跳到源码对应位置。
- **导出 PDF** 生成 `文档标题.pdf` 并下载。

### 在文档里阅读

Typst 块在文档中直接显示排版结果。鼠标悬停可看到 **编辑 / PDF / 重新编译** 按钮；双击页面也可进入工作台。多页文档会按页纵向排列。

### 设置

顶栏 `T` → **设置**：

- **编译引擎**：自动（优先本地）/ 本地 Typst CLI / 内置 WebAssembly；
- **Typst 可执行文件**：留空自动查找，或填写完整路径；
- **项目保存位置**：全局项目目录，支持原生文件夹选择；
- **本地 Typst 状态**：检测并显示版本与路径；
- 输入时自动编译、自动保存；
- **自动编译延迟 / 自动保存延迟**（毫秒）；
- **默认预览缩放**、**显示行号**；
- **在项目中保留 PDF**；
- 编辑器字号、预览最大宽度；
- 清空本次会话的编译缓存；
- 查看内置字体说明。

## 限制

- **本地 Typst 仅桌面端可用**。浏览器和移动端只能使用内置 WebAssembly；WebAssembly 不支持 `@preview/...` 包和系统字体。
- **项目文件仍需手动管理**：设置项目目录后，本地引擎支持 `#include` / `#import` / 图片，但插件不提供项目文件树或资源导入界面；需要自己把文件放进对应文件夹。浏览器和内置 WASM 无法读取这些文件。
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
   ├─ 块渲染器：SVG → <img> 原地显示
   └─ 工作台页签：CodeMirror 6 → 自动保存 updateBlock → 实时预览 / PDF
```

- **自定义块**：思源 3.8.3+ 的 `customBlockRenders` 接口，内容保存在块的 `data-content`，因此可被搜索、同步与历史记录。
- **本地引擎**：桌面端通过 SiYuan 的 Electron `window.require` 调用 `child_process.execFile`，把源码写入临时目录或选定的项目目录，运行 `typst compile --diagnostic-format short --root <项目或临时目录> --font-path <插件字体> ...`，读取生成的 SVG 或 PDF，并解析短格式错误。支持 `@preview` 包、系统字体和项目内的相对文件。
- **WASM 回退**：`@jsfi/typst-wasm`（Typst 0.15.1）在独立 ES module worker 中运行，不阻塞编辑器；浏览器和未安装本地 Typst 的机器使用它。
- **字体**：Noto Sans SC VF、Libertinus Serif、New Computer Modern Math、DejaVu Sans Mono，均随插件分发；本地引擎会额外使用系统字体。
- **编辑器**：CodeMirror 6 + 一个轻量的 Typst StreamLanguage 语法高亮。

## 开发

```bash
npm install
npm run check          # TypeScript 类型检查
npm run sync-assets    # 同步 wasm / 字体 / 清单到 public/
npm run build          # 生产构建 + zip
npm run test:worker    # 用 Node worker 跑通同一份 typst-worker.js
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
