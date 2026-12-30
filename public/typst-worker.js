/*
 * Typst compiler worker.
 *
 * This file is copied verbatim into the plugin package and loaded as an ES module
 * worker. It deliberately does not go through the bundler: the wasm bindings are
 * shipped next to it in ./vendor and loaded from an absolute URL provided by the
 * plugin, so the 27 MB wasm binary never has to pass through Vite's module graph.
 */
import init, { Compiler, version } from "./vendor/typst_wasm.js";

/** @type {Compiler | null} */
let compiler = null;
/** @type {Promise<void> | null} */
let initializing = null;
let engineError = "";

function post(message, transfer) {
    self.postMessage(message, transfer || []);
}

async function fetchBytes(url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`无法加载 ${url.split("/").pop()}（HTTP ${response.status}）`);
    }
    return new Uint8Array(await response.arrayBuffer());
}

async function initEngine(wasmUrl, fontUrls) {
    post({type: "status", stage: "wasm"});
    await init({module_or_path: wasmUrl});
    compiler = new Compiler();
    const total = fontUrls.length;
    for (let index = 0; index < total; index++) {
        const url = fontUrls[index];
        post({
            type: "status",
            stage: "fonts",
            current: index + 1,
            total,
            font: decodeURIComponent(url.split("/").pop() || ""),
        });
        const bytes = await fetchBytes(url);
        compiler.addFont(bytes);
    }
    post({type: "ready", typstVersion: version()});
}

function ensureEngine() {
    if (compiler) {
        return Promise.resolve();
    }
    if (engineError) {
        return Promise.reject(new Error(engineError));
    }
    return initializing || Promise.reject(new Error("编译器尚未初始化"));
}

function toPlainDiagnostics(diagnostics) {
    return diagnostics.map((item) => {
        let json;
        try {
            json = item.toJSON();
        } catch {
            json = {severity: "error", message: String(item), hints: []};
        }
        return {
            severity: json.severity === "warning" ? "warning" : "error",
            message: json.message || "",
            path: json.path,
            line: json.line,
            column: json.column,
            hints: Array.isArray(json.hints) ? json.hints : [],
        };
    });
}

async function handleCompile(message) {
    const started = performance.now();
    try {
        await ensureEngine();
        const bytes = new TextEncoder().encode(message.source);
        compiler.addFile("/main.typ", bytes);
        if (typeof message.bibliography === "string") {
            compiler.addFile("/references.bib", new TextEncoder().encode(message.bibliography));
        }
        compiler.setMain("/main.typ");
        if (message.format === "pdf") {
            const result = compiler.compilePdf({tagged: true});
            const diagnostics = toPlainDiagnostics(result.diagnostics);
            const pdf = result.pdf;
            if (!pdf) {
                post({type: "result", id: message.id, ok: false, diagnostics, duration: performance.now() - started});
                return;
            }
            const copy = pdf.slice();
            post(
                {type: "result", id: message.id, ok: true, pdf: copy, diagnostics, duration: performance.now() - started},
                [copy.buffer],
            );
            return;
        }
        const result = compiler.compileSvg();
        post({
            type: "result",
            id: message.id,
            ok: Boolean(result.svg),
            svg: result.svg,
            diagnostics: toPlainDiagnostics(result.diagnostics),
            duration: performance.now() - started,
        });
    } catch (error) {
        post({
            type: "result",
            id: message.id,
            ok: false,
            diagnostics: [{
                severity: "error",
                message: error instanceof Error ? error.message : String(error),
                hints: [],
            }],
            duration: performance.now() - started,
        });
    }
}

self.onmessage = (event) => {
    const message = event.data;
    if (!message || typeof message !== "object") {
        return;
    }
    if (message.type === "init") {
        if (!initializing && !compiler) {
            initializing = initEngine(message.wasmUrl, message.fontUrls).catch((error) => {
                engineError = error instanceof Error ? error.message : String(error);
                initializing = null;
                post({type: "init-error", message: engineError});
                throw error;
            });
        }
        return;
    }
    if (message.type === "compile") {
        post({type: "busy", id: message.id});
        void handleCompile(message);
    }
};
