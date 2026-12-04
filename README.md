# Typst Notes · a Typst plugin for SiYuan

Write and typeset notes with [Typst](https://typst.app) inside SiYuan. The source lives in a SiYuan custom block. On desktop the plugin prefers a locally installed Typst CLI, which brings packages, system fonts and the real CLI behaviour; without it, the bundled WebAssembly compiler takes over. Results render in place as real multi-page pages, and a full-screen studio provides a source editor, live preview and PDF export for longer sessions.

![The Typst studio](screenshots/studio.png)

## Features

- **Inline Typst blocks.** Insert one from the top bar, the editor toolbar, the slash menu or the command palette. The block renders real pages, not a picture of a page.
- **Local Typst first on desktop.** The plugin finds the `typst` executable and uses the full CLI: `@preview` packages, system fonts and your installed Typst version. If it is missing, the bundled WebAssembly compiler takes over; browsers always use WebAssembly.
- **The source stays in SiYuan.** A block's Typst source is its content, so it is part of full-text search, sync, history and export rather than a private plugin database.
- **Whole-document mode.** Create a Typst document in one step and organize it in the document tree like any other note. Opening the document shows the typeset result; press **Edit** to open the studio.
- **Studio.** CodeMirror 6 source editor, live SVG preview, auto save, draggable split, zoom, and diagnostics that jump to the offending line. `Ctrl/⌘ + S` saves immediately.
- **PDF export.** Either the local Typst or the bundled compiler produces a PDF containing Chinese text, maths and code; the browser or desktop app downloads it.
- **Offline fallback.** Without a local Typst, the bundled compiler and fonts work with no CDN or network. A local Typst is installed by you and needs network access for the first `@preview` package download.
- **Chinese-first fonts.** Noto Sans SC variable font (with usable weights and italics), Libertinus Serif for Typst's default Latin serif, New Computer Modern Math for maths, and DejaVu Sans Mono for code.
- **Compile cache and inline errors.** Repeated source hits the cache; errors appear in the block and in the studio, and can be clicked to jump to the source line.

![A Typst block inside a document](screenshots/block.png)

## Install

### From the archive

1. Get `siyuan-typst-notes.zip` (or the `dist/` build).
2. Extract it so that `plugin.json` is at:

   ```text
   <workspace>/data/plugins/siyuan-typst-notes/plugin.json
   ```

3. Open SiYuan → Settings → Marketplace → Downloaded, enable **Typst Notes**, then refresh the UI.
4. A blue `T` icon appears in the top bar when the plugin is loaded.

> Upgrading from the old `siyuan-typst` package? On load the plugin migrates blocks from `;;;siyuan-typst/typst` to `;;;siyuan-typst-notes/typst` and attempts to carry over the old settings. Old studio tabs are restored where possible.

### From source

```bash
npm install
npm run build       # writes dist/ and siyuan-typst-notes.zip
```

Building needs Node.js 22 or newer. `npm run sync-assets` copies the wasm module and fonts into `public/`; the Chinese font is taken from `assets/fonts/NotoSansSC-VF.ttf`, then from a system font, or downloaded if neither exists.

### Install a local Typst (recommended on desktop)

A local Typst unlocks the full feature set: `@preview/...` packages, system fonts and the exact CLI behaviour.

- Windows: `winget install --id Typst.Typst`
- macOS: `brew install typst`
- Any platform with Cargo: `cargo install --locked typst-cli`

The plugin detects it automatically. You can also choose **Local Typst CLI** under **Settings → Compiler engine**, enter the full executable path under **Typst executable** (for example `C:\Users\you\AppData\Local\Microsoft\WinGet\Links\typst.exe`), and press **Detect** to check it.

### Save a Typst project (desktop)

Local compilation uses a system temporary directory by default and removes it afterwards. To keep a project and use multi-file includes or images:

1. Open **Settings → Project location** and choose a folder (or press **Default**).
2. You can also choose a project folder while creating a Typst document. The studio’s folder button offers **Choose project location / Restore global location** later.
3. Each Typst block gets a `<document title>-<blockId>/` folder containing `main.typ`.
3. Put `chapter.typ`, `fig.png` and other files in the same folder, then use them normally:

   ```typst
   #include "chapter.typ"
   #import "utils.typ": helper
   #image("fig.png")
   ```

4. A folder button appears in the studio header to open the project directory.

`main.typ` is a mirror of the block source and is overwritten on every save or local compile. **The block remains the source of truth**; editing `main.typ` directly will be replaced next time, while other files in the folder are preserved.

## Usage

### Insert a Typst block

In any document:

- click `T` in the top bar → **Insert Typst block**;
- or use the `T` button in the editor toolbar;
- or type `/typst` on an empty line and choose **Typst document block**;
- or search for “Insert Typst block” in the command palette.

The new block contains a short example and the studio opens automatically.

### Create a Typst document

Click `T` → **New Typst document**, then enter a title. The plugin creates a document under `/Typst/` in the current notebook. The document contains a single Typst block, and the studio opens after creation.

### Work in the studio

- Edit `main.typ` on the left and follow the preview on the right. Drag the divider to change the split.
- The preview refreshes about 0.5 s after you stop typing; the source is written back to the SiYuan block after about 1.2 s.
- `Ctrl/⌘ + S` saves immediately.
- The footer shows line and character counts, compile time and page count.
- Compile errors appear below the preview. Click an error line to jump to that line in the source.
- **Export PDF** creates `<document title>.pdf` and downloads it.

### Read in the document

A Typst block displays its typeset result directly in the document. Hover over it for **Edit / PDF / Recompile**, or double-click a page to open the studio. Multi-page documents are stacked page by page.

### Settings

Click `T` → **Settings** to control:

- **Compiler engine**: Auto (prefer local) / Local Typst CLI / Bundled WebAssembly;
- **Typst executable**: empty for automatic discovery, or a full path;
- **Project location**: a global project folder with a native folder picker;
- **Local Typst status**: detect and show the version and path;
- compile while typing and auto save;
- **auto compile / save delays** in milliseconds;
- **default preview zoom** and **line numbers**;
- **keep PDF in project**;
- editor font size and maximum preview width;
- clearing the compile cache for the current session;
- the bundled font summary.

## Limitations

- **A local Typst is desktop-only.** Browsers and mobile use the bundled WebAssembly compiler, which does not support `@preview/...` packages or system fonts.
- **Project files are managed manually.** With a project folder and the local engine, `#include` / `#import` / images work, but the plugin does not provide a project file tree or asset importer; put files into the folder yourself. Browsers and the bundled WebAssembly engine cannot read them.
- WebAssembly's first load reads about 25.7 MB of wasm and 20 MB of fonts from the local plugin directory, then caches them. The extracted package is about 50 MB because the offline fallback is kept.
- SiYuan's publish service is not supported (`disabledInPublish: true`).
- A line consisting of `;;;` cannot appear in the source: it is the boundary marker of a SiYuan custom block. The editor refuses to save such source.
- PDF export uses the browser download flow; it does not write into SiYuan assets yet.
- Local compilation writes the source to a system temporary directory and calls `typst` with a per-compile `--root`, then removes it.

## How it works

```text
SiYuan document
└─ custom block (data-info="siyuan-typst-notes/typst", data-content=Typst source)
   ├─ engine selection
   │  ├─ local Typst CLI (desktop, preferred): temp main.typ → typst compile → SVG/PDF
   │  └─ bundled WASM (fallback): worker + typst wasm → one SVG per page
   ├─ block renderer: SVG → <img> in place
   └─ studio tab: CodeMirror 6 → auto save updateBlock → live preview / PDF
```

- **Custom block.** Rendering uses SiYuan 3.8.3+ `customBlockRenders`. The source is stored in the block's `data-content`, which is why it participates in search, sync and history.
- **Local engine.** On desktop the plugin reaches Node through SiYuan's Electron `window.require`, calls `child_process.execFile`, writes the source to a temporary or selected project directory, runs `typst compile --diagnostic-format short --root <project-or-temp> --font-path <plugin fonts> ...`, reads the generated SVG or PDF and parses the short diagnostics. This is where packages, system fonts and relative project files come from.
- **WASM fallback.** `@jsfi/typst-wasm` (Typst 0.15.1) runs in a separate ES module worker, so editing stays responsive; browsers and machines without Typst use it.
- **Fonts.** Noto Sans SC VF, Libertinus Serif, New Computer Modern Math and DejaVu Sans Mono ship with the plugin; the local engine also sees system fonts.
- **Editor.** CodeMirror 6 with a small Typst StreamLanguage for highlighting.

## Development

```bash
npm install
npm run check          # TypeScript type check
npm run sync-assets    # copy wasm / fonts / manifest into public/
npm run build          # production build and zip
npm run test:worker    # run the real typst-worker.js under Node
```

To iterate against a live SiYuan install, link `dist/` into the plugin directory (Windows):

```powershell
New-Item -ItemType Junction `
  -Path "$env:USERPROFILE\SiYuan\data\plugins\siyuan-typst-notes" `
  -Target "<repo>\dist"
```

After rebuilding, reload the plugin in Settings → Marketplace → Downloaded, or refresh the UI.

## Licence

- Plugin code: MIT. See [LICENSE](LICENSE).
- Typst compiler and default fonts: see `licenses/typst-wasm.txt`.
- Noto Sans SC: SIL Open Font License 1.1, see `licenses/NotoSansSC.txt`.
