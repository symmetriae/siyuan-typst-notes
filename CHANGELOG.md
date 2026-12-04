# Changelog

## 0.5.0

- More settings: compile/save delays, default zoom, line numbers, keep PDF in project.
- Per-document project location: choose a folder while creating a Typst document, or change it from the studio’s folder menu.
- The chosen folder is stored in the block’s `custom-typst-project` attribute, so source and includes stay together.
- Native folder picker on Windows/macOS/Linux instead of the directory-upload picker.
- Remove private workspace names and personal paths from README screenshots and metadata.

## 0.4.0

- Rename the plugin package to `siyuan-typst-notes` to avoid confusion with the separate `siyuan-typst-formula` plugin.
- Migrate existing `;;;siyuan-typst/typst` blocks to the new block info on load.
- Migrate legacy plugin settings and keep old studio tabs working through a compatibility model alias.

## 0.3.0

- Choose a persistent Typst project folder in settings; each block gets a `title-blockId` folder with a `main.typ` mirror.
- Persistent projects support `#include` / `#import`, images and other relative assets with the local Typst engine.
- Folder picker, default-location button and “open project folder” action in settings and the studio.
- Project source is mirrored on every save and local compile; the block remains the source of truth.

## 0.2.0

- Prefer a locally installed Typst CLI on desktop: `@preview` packages, system fonts, and the exact installed CLI version.
- Engine setting: Auto / Local Typst / bundled WebAssembly, with automatic detection and fallback.
- Optional custom `typst` executable path and a detection status panel in settings.
- Backend label (`Local` / `WASM`) in block and studio status.
- Keep the offline WebAssembly compiler for browsers and machines without Typst.

## 0.1.0

- Inline Typst custom blocks with multi-page SVG rendering.
- Full-screen Typst studio tab: CodeMirror 6 source editor, live preview, auto save, zoom, diagnostics.
- One-click “New Typst document” under `/Typst/` in the current notebook.
- Offline WebAssembly compiler (Typst 0.15.1) with bundled Noto Sans SC, New Computer Modern Math and DejaVu Sans Mono.
- PDF export with Chinese text, maths and code.
- Compile cache and error line navigation.
- Settings for auto compile/save, editor font size, preview width and cache reset.
