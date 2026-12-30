# Typst Notes · a Typst plugin for SiYuan

Write and typeset notes with [Typst](https://typst.app) inside SiYuan. The source lives in a SiYuan custom block. On desktop the plugin prefers a locally installed Typst CLI, which brings packages, system fonts and the real CLI behaviour; without it, the bundled WebAssembly compiler takes over. An optional TinyMist language server adds diagnostics, completion, hover documentation, signature help and semantic highlighting in the studio. Results render in place as real multi-page pages, and a full-screen studio provides a source editor, live preview and PDF export for longer sessions.

> Current version: 0.7.1. See [CHANGELOG.md](CHANGELOG.md) for release notes.

![The Typst studio](screenshots/studio.png)

## Features

- **Inline Typst blocks.** Insert one from the top bar, the editor toolbar, the slash menu or the command palette. The block renders real pages, not a picture of a page.
- **Local Typst first on desktop.** The plugin finds the `typst` executable and uses the full CLI: `@preview` packages, system fonts and your installed Typst version. If it is missing, the bundled WebAssembly compiler takes over; browsers always use WebAssembly.
- **The source stays in SiYuan.** A block's Typst source is its content, so it is part of full-text search, sync, history and export rather than a private plugin database.
- **Whole-document mode.** Create a Typst document in one step and organize it in the document tree like any other note. Opening the document shows the typeset result; press **Edit** to open the studio.
- **Flexible save location.** Create documents in any notebook subdirectory and configure a default save directory.
- **Studio.** CodeMirror 6 source editor, live SVG preview, auto save, draggable split, zoom, and diagnostics that jump to the offending line. `Ctrl/⌘ + S` saves immediately.
- **TinyMist intelligence.** On desktop, an optional TinyMist LSP process provides semantic highlighting, inline diagnostics, completion, hover documentation and signature help. Without TinyMist, the built-in Typst syntax highlighter remains active.
- **References and block links.** Insert SiYuan block references with `((blockId "anchor"))` and edit BibTeX references in the studio. Both local Typst and WebAssembly compile citations and bibliographies.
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

### Install TinyMist (optional, desktop)

[TinyMist](https://github.com/Myriad-Dreamin/tinymist) is the Typst language server used for editor intelligence. Download a build for your platform from the [official releases](https://github.com/Myriad-Dreamin/tinymist/releases), put `tinymist` (or `tinymist.exe`) on `PATH`, and enable **TinyMist language service** in the plugin settings.

If auto-detection does not find it, enter the full executable path under **TinyMist executable** and press **Detect**. The studio footer shows the language-service status. TinyMist is desktop-only; browsers and mobile keep the built-in syntax highlighter.

### Save to a notebook

A Typst document is a normal SiYuan document stored in the **SiYuan notebook** you choose.

- **Settings → Default save directory** sets the default notebook and directory used by new Typst documents.
- **New Typst document** includes a notebook and directory picker; the document can be created at the root or in any subdirectory.
- Afterwards you can move, rename or drag it in the SiYuan file tree like any other document.
- The document contains one Typst block; the source is saved, synced, searched and versioned with the document.

> The current model is “one document + one Typst block”. There is no separate on-disk project directory and no multi-file `#include` / `#import` project yet. A local Typst CLI still provides packages and system fonts.

The studio’s **Save** button and auto save write directly back to the block; the footer shows **Saved / Unsaved / Save failed**.

## Usage

### Insert a Typst block

In any document:

- click `T` in the top bar → **Insert Typst block**;
- or use the `T` button in the editor toolbar;
- or type `/typst` on an empty line and choose **Typst document block**;
- or search for “Insert Typst block” in the command palette.

The new block is empty and the studio opens automatically; no starter template is inserted.

### Create a Typst document

Click `T` → **New Typst document**, then enter a title and choose a save directory. The plugin creates the document at the root or in a subdirectory of the selected notebook. The document contains a single Typst block, and the studio opens after creation.

### Work in the studio

- Edit `main.typ` on the left and follow the preview on the right. Drag the divider to change the split.
- The preview refreshes about 0.5 s after you stop typing; the source is written back to the SiYuan block after about 1.2 s.
- `Ctrl/⌘ + S` saves immediately.
- The footer shows line and character counts, compile time and page count.
- Compile errors appear below the preview. Click an error line to jump to that line in the source.
- With TinyMist enabled, the editor also shows semantic highlighting, completion, hover documentation and signature help; diagnostics appear in the gutter and can be clicked to jump to the source.
- **Export PDF** creates `<document title>.pdf` and downloads it.

### References and block links

Use a SiYuan block reference in Typst source. Type `((` to search and select a block, or write the reference directly:

```typst
参见 ((20260402153329-yantunq "目标块"))。
```

The plugin resolves the block text at compile time and emits a `siyuan://blocks/...` link. The source stored in the SiYuan block is not rewritten. Both the SVG preview and PDF export keep the link, and clicking it in the preview opens the target block in SiYuan.

For citations, click **References** in the studio toolbar, edit the BibTeX entries and save them. Then use Typst's normal bibliography syntax:

```typst
Cite @einstein1905.

#bibliography("references.bib", style: "ieee")
```

The bibliography is stored in the block's `custom-typst-bibliography` attribute and is available to both compilers and TinyMist.

### Read in the document

A Typst block displays its typeset result directly in the document. Hover over it for **Edit / PDF / Recompile**, or double-click a page to open the studio. Multi-page documents are stacked page by page.

### Settings

Click `T` → **Settings** to control:

- **Compiler engine**: Auto (prefer local) / Local Typst CLI / Bundled WebAssembly;
- **Typst executable**: empty for automatic discovery, or a full path;
- **TinyMist language service** and **TinyMist executable**: enable editor intelligence and configure the desktop LSP binary;
- **TinyMist status**: detect and show the version and path;
- **Default save directory**: the notebook and internal directory used for new Typst documents;
- **Local Typst status**: detect and show the version and path;
- compile while typing and auto save;
- **auto compile / save delays** in milliseconds;
- **default preview zoom** and **line numbers**;
- editor font size and maximum preview width;
- clearing the compile cache for the current session;
- the bundled font summary.

## Limitations

- **A local Typst is desktop-only.** Browsers and mobile use the bundled WebAssembly compiler, which does not support `@preview/...` packages or system fonts.
- **TinyMist is desktop-only.** Browsers and mobile keep the built-in syntax highlighter. TinyMist receives a temporary `.typ` mirror of the open block; multi-file workspace support is not part of this integration yet.
- Block references are resolved into text and `siyuan://blocks/...` links, but they do not yet appear in SiYuan's backlink panel.
- The current model is **one SiYuan document + one Typst block**; multi-file `#include` / `#import` projects and a separate on-disk project directory are not supported yet.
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
   ├─ TinyMist LSP (desktop, optional): temp block.typ → diagnostics / completion / hover / semantic tokens
   ├─ block renderer: SVG → <img> in place
   └─ studio tab: CodeMirror 6 → auto save updateBlock → live preview / PDF
```

- **Custom block.** Rendering uses SiYuan 3.8.3+ `customBlockRenders`. The source is stored in the block's `data-content`, which is why it participates in search, sync and history.
- **Local engine.** On desktop the plugin reaches Node through SiYuan's Electron `window.require`, calls `child_process.execFile`, writes the source to a system temporary directory, runs `typst compile --diagnostic-format short --root <temp> --font-path <plugin fonts> ...`, reads the generated SVG or PDF and parses the short diagnostics. This is where packages and system fonts come from.
- **WASM fallback.** `@jsfi/typst-wasm` (Typst 0.15.1) runs in a separate ES module worker, so editing stays responsive; browsers and machines without Typst use it.
- **Fonts.** Noto Sans SC VF, Libertinus Serif, New Computer Modern Math and DejaVu Sans Mono ship with the plugin; the local engine also sees system fonts.
- **Editor.** CodeMirror 6 with a small Typst StreamLanguage fallback. When TinyMist is available, one persistent `tinymist lsp` process serves the open studio documents over stdio.

## Development

```bash
npm install
npm run check          # TypeScript type check
npm test               # core automated tests
npm run sync-assets    # copy wasm / fonts / manifest into public/
npm run build          # production build and zip
npm run test:worker    # run the real typst-worker.js under Node
npm run test:tinymist  # optional real LSP smoke test; set TINYMIST_PATH if needed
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
