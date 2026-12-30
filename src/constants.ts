export const PLUGIN_NAME = "siyuan-typst-notes";
export const CUSTOM_BLOCK_TYPE = "typst";
export const STUDIO_TAB_TYPE = "typst-studio";
export const STORAGE_NAME = "typst-config";

/** Plugin id used before 0.4.0; kept only for data and block migration. */
export const LEGACY_PLUGIN_NAME = "siyuan-typst";
export const LEGACY_CUSTOM_BLOCK_INFO = `${LEGACY_PLUGIN_NAME}/${CUSTOM_BLOCK_TYPE}`;

export const CUSTOM_BLOCK_INFO = `${encodeURIComponent(PLUGIN_NAME)}/${encodeURIComponent(CUSTOM_BLOCK_TYPE)}`;

export const FONT_FILES = [
    "NotoSansSC-VF.ttf",
    "NewCMMath-Regular.otf",
    "DejaVuSansMono.ttf",
    "DejaVuSansMono-Bold.ttf",
    "LibertinusSerif-Regular.otf",
    "LibertinusSerif-Bold.otf",
    "LibertinusSerif-Italic.otf",
    "LibertinusSerif-BoldItalic.otf",
] as const;

export const WASM_FILE = "vendor/typst_wasm_bg.wasm";
export const WORKER_FILE = "typst-worker.js";

let cachedBase: string | undefined;

/** Absolute URL of the plugin asset directory, e.g. http://127.0.0.1:6806/plugins/siyuan-typst/ */
export function pluginBaseUrl(): string {
    if (cachedBase) {
        return cachedBase;
    }
    const marker = `/plugins/${PLUGIN_NAME}/`;
    const script = Array.from(document.scripts).find((item) => item.src && item.src.includes(marker));
    if (script) {
        cachedBase = script.src.slice(0, script.src.indexOf(marker) + marker.length);
        return cachedBase;
    }
    // SiYuan serves plugin packages from the workspace root, while the app shell itself
    // lives under /stage/build/<frontend>/. Resolve against the origin, not the page.
    cachedBase = new URL(`/plugins/${PLUGIN_NAME}/`, window.location.origin).href;
    return cachedBase;
}

export function pluginAssetUrl(path: string): string {
    return new URL(path.replace(/^\/+/, ""), pluginBaseUrl()).href;
}

export type TypstEngine = "auto" | "local" | "wasm";
export type TypstBackend = "local" | "wasm";

export interface TypstConfig {
    autoCompile: boolean;
    autoSave: boolean;
    editorFontSize: number;
    previewMaxWidth: number;
    /** auto prefers a local Typst CLI on desktop, then falls back to WebAssembly. */
    engine: TypstEngine;
    /** Optional absolute path to the typst executable; empty means auto-detect. */
    typstPath: string;
    /** Enable TinyMist language intelligence in the studio. */
    tinymistEnabled: boolean;
    /** Optional absolute path to the tinymist executable; empty means auto-detect. */
    tinymistPath: string;
    /** Optional folder for legacy filesystem projects; unused by notebook storage. */
    projectRoot: string;
    /** Notebook used by "New Typst document"; empty means the current notebook. */
    defaultNotebook: string;
    /** Directory inside the default notebook; ignored when defaultNotebook is empty. */
    defaultPath: string;
    autoCompileDelay: number;
    autoSaveDelay: number;
    defaultZoom: number;
    showLineNumbers: boolean;
    /** Copy the exported PDF into the project folder when one is used. */
    keepProjectPdf: boolean;
}

export const DEFAULT_CONFIG: TypstConfig = {
    autoCompile: true,
    autoSave: true,
    editorFontSize: 14,
    previewMaxWidth: 900,
    engine: "auto",
    typstPath: "",
    tinymistEnabled: true,
    tinymistPath: "",
    projectRoot: "",
    defaultNotebook: "",
    defaultPath: "/",
    autoCompileDelay: 450,
    autoSaveDelay: 1200,
    defaultZoom: 1,
    showLineNumbers: true,
    keepProjectPdf: true,
};

export interface TypstProjectContext {
    blockId?: string;
    title?: string;
    /** Per-block project folder override, stored in the block's custom-typst-project attr. */
    projectDir?: string;
    /** BibTeX contents stored in the block's custom-typst-bibliography attr. */
    bibliography?: string;
}

export interface LocalTypstInfo {
    available: boolean;
    path: string;
    version: string;
    error?: string;
}

export interface TypstDiagnostic {
    severity: "error" | "warning";
    message: string;
    path?: string;
    line?: number;
    column?: number;
    hints: string[];
}

export interface TypstCompileResult {
    ok: boolean;
    svg?: string[];
    diagnostics: TypstDiagnostic[];
    duration: number;
    cached: boolean;
    backend: TypstBackend;
    /** Local Typst version when backend is "local". */
    typstVersion?: string;
}

export interface TypstPdfResult {
    ok: boolean;
    pdf?: Uint8Array;
    diagnostics: TypstDiagnostic[];
    duration: number;
    backend: TypstBackend;
    typstVersion?: string;
}
