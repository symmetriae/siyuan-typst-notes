# Changelog

## 0.7.3

- Add SiYuan block references using `((blockId "anchor"))`, resolved into Typst links at compile time while preserving the stored source.
- Add block-search suggestions when typing `((` in the studio editor.
- Make `siyuan://blocks/...` links in Typst SVG previews clickable.
- Add BibTeX bibliography editing in the studio and compile `references.bib` for both local Typst and WebAssembly.
- Show bibliography files to TinyMist for citation diagnostics and completion.
- Fix inline SVG pages turning black in the preview by preserving color attributes such as `fill="#ffffff"`.
- Preserve `custom-typst-bibliography` when saving Typst source.

## 0.7.1

- Fix TinyMist semantic highlighting moving the visible caret to an earlier identical inline formula while typing.

## 0.7.0

- Add optional TinyMist language-service integration on desktop.
- Provide semantic highlighting, inline diagnostics, completion, hover documentation and signature help in the studio.
- Add TinyMist enable, executable-path, detection and status settings; one persistent `tinymist lsp` process is shared by open studio documents.
- Keep the built-in Typst syntax highlighter when TinyMist is unavailable or disabled.
- Add LSP protocol tests and an optional real TinyMist smoke test (`npm run test:tinymist`).

## 0.6.10

- Create Typst documents in any notebook subdirectory and persist a default save directory.
- Fix Typst block lookup so other custom blocks are not opened or counted, and keep document order deterministic.
- Serialize studio saves and flush pending changes before closing a tab.
- Refresh the inline block preview after saving from the studio.
- Add automated core tests for block parsing, directory paths and save ordering.

## 0.6.9

- Point `plugin.json` at the actual GitHub repository.
- Produce `package.zip` for the SiYuan marketplace release.

## 0.6.8

- Remove the experimental Savor smooth-caret suppression because it made the caret invisible when editing normal text in the same document.

## 0.6.7

- Experimentally hide the Savor smooth caret in documents containing Typst blocks. This did not resolve the issue and was removed in 0.6.8.

## 0.6.6

- Experimentally hide the Savor smooth caret while a Typst block was selected or hovered. This did not resolve the issue.
- Restore the original inline block border/background/page shadow; the earlier border and height changes were based on a wrong diagnosis.

## 0.6.5

- Make the inline preview background white and remove the page shadow, so the side edge of a tall A4 page no longer looks like a dark vertical line.

## 0.6.4

- Remove the 1px border around inline Typst blocks; on a tall A4 page this border ran down the whole editor as a vertical line.
- Limit inline previews to 60vh with internal scrolling.

## 0.6.3

- Constrain inline Typst previews to 78vh with internal scrolling, so tall default A4 pages (for example a document with only `= Hello world`) cannot leave a page edge or border running through the whole editor.
- Remove the wide page shadow that looked like a dark vertical band on tall pages.

## 0.6.2

- Remove the vertical border on the studio splitter that could look like a black line through the editor/application.
- Clip the studio body so the splitter cannot overflow its tab.

## 0.6.1

- New Typst blocks and documents start empty; the sample/starter template is removed.
- Empty blocks show a “空白 Typst 文档 / 开始编辑” placeholder instead of compiling a blank page.

## 0.6.0

- Store Typst documents in a selected SiYuan notebook, with a notebook picker when creating a document and a default-notebook setting.
- Remove the filesystem project-folder UI that mixed up “notebook” with an OS folder.
- Simplify saving back to the block: manual save and auto save write the custom block directly, and report success or failure in the studio footer.
- Create new Typst documents directly at the root of the selected notebook.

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
