import {
    FONT_FILES,
    pluginAssetUrl,
    WASM_FILE,
    WORKER_FILE,
    type TypstCompileResult,
    type TypstDiagnostic,
    type TypstPdfResult,
} from "../constants";
import {hashString} from "../util";

type WorkerStatus = {
    stage: "wasm" | "fonts";
    current?: number;
    total?: number;
    font?: string;
};

export type CompilerStatusListener = (status: {stage: "loading"; detail: string}) => void;

interface PendingRequest {
    resolve: (value: unknown) => void;
    reject: (reason: Error) => void;
    timer: number;
}

const CACHE_LIMIT = 24;
const COMPILE_TIMEOUT = 120_000;

/**
 * The browser/WebAssembly compiler. It is also the fallback on desktop when the
 * local Typst CLI is missing or an engine is explicitly set to "wasm".
 */
export class WasmTypstCompiler {
    private worker: Worker | null = null;
    private ready: Promise<void> | null = null;
    private pending = new Map<number, PendingRequest>();
    private sequence = 0;
    private cache = new Map<string, TypstCompileResult>();
    private statusListeners = new Set<CompilerStatusListener>();

    onStatus(listener: CompilerStatusListener): () => void {
        this.statusListeners.add(listener);
        return () => this.statusListeners.delete(listener);
    }

    private emitStatus(detail: string) {
        this.statusListeners.forEach((listener) => listener({stage: "loading", detail}));
    }

    private ensureWorker(): Promise<void> {
        if (this.ready) {
            return this.ready;
        }
        this.ready = new Promise<void>((resolve, reject) => {
            let worker: Worker;
            try {
                worker = new Worker(pluginAssetUrl(WORKER_FILE), {type: "module", name: "typst-compiler"});
            } catch (error) {
                this.ready = null;
                reject(new Error(`无法创建 Typst 编译线程：${error instanceof Error ? error.message : String(error)}`));
                return;
            }
            this.worker = worker;
            let settled = false;
            const fail = (message: string) => {
                if (settled) {
                    return;
                }
                settled = true;
                this.ready = null;
                this.worker?.terminate();
                this.worker = null;
                this.rejectAll(new Error(message));
                reject(new Error(message));
            };
            const timer = window.setTimeout(() => fail("Typst 引擎加载超时，请检查浏览器控制台。"), 90_000);
            worker.addEventListener("error", (event) => {
                fail(event.message || "Typst 编译线程异常退出。");
            });
            worker.addEventListener("message", (event: MessageEvent) => {
                const data = event.data;
                if (!data || typeof data !== "object") {
                    return;
                }
                if (data.type === "status" && data.stage) {
                    const status = data as WorkerStatus;
                    if (status.stage === "wasm") {
                        this.emitStatus("正在加载 Typst 编译引擎…");
                    } else if (status.stage === "fonts") {
                        this.emitStatus(`正在加载字体 ${status.current}/${status.total}…`);
                    }
                    return;
                }
                if (data.type === "ready") {
                    settled = true;
                    window.clearTimeout(timer);
                    this.emitStatus("Typst WebAssembly 引擎已就绪");
                    resolve();
                    return;
                }
                if (data.type === "init-error") {
                    fail(data.message || "Typst 引擎初始化失败。");
                    return;
                }
                if (data.type === "result") {
                    const request = this.pending.get(data.id);
                    if (!request) {
                        return;
                    }
                    window.clearTimeout(request.timer);
                    this.pending.delete(data.id);
                    request.resolve(data);
                }
            });
            worker.postMessage({
                type: "init",
                wasmUrl: pluginAssetUrl(WASM_FILE),
                fontUrls: FONT_FILES.map((file) => pluginAssetUrl(`fonts/${file}`)),
            });
        });
        return this.ready;
    }

    private rejectAll(error: Error) {
        this.pending.forEach((request) => {
            window.clearTimeout(request.timer);
            request.reject(error);
        });
        this.pending.clear();
    }

    private request<T>(payload: Record<string, unknown>): Promise<T> {
        if (!this.worker) {
            throw new Error("Typst 编译线程尚未启动。");
        }
        const id = ++this.sequence;
        return new Promise<T>((resolve, reject) => {
            const timer = window.setTimeout(() => {
                this.pending.delete(id);
                reject(new Error("Typst 编译超时。"));
            }, COMPILE_TIMEOUT);
            this.pending.set(id, {
                resolve: resolve as (value: unknown) => void,
                reject,
                timer,
            });
            this.worker!.postMessage({...payload, id});
        });
    }

    async compileSvg(source: string, bibliography?: string): Promise<TypstCompileResult> {
        const key = `${hashString(source)}\u0000${hashString(bibliography || "")}`;
        const cached = this.cache.get(key);
        if (cached) {
            return {...cached, cached: true};
        }
        await this.ensureWorker();
        const result = await this.request<{
            ok: boolean;
            svg?: string[];
            diagnostics: TypstDiagnostic[];
            duration: number;
        }>({type: "compile", format: "svg", source, bibliography});
        const compileResult: TypstCompileResult = {
            ok: result.ok && Boolean(result.svg?.length),
            svg: result.svg,
            diagnostics: result.diagnostics || [],
            duration: result.duration,
            cached: false,
            backend: "wasm",
        };
        if (compileResult.ok) {
            this.cache.set(key, compileResult);
            while (this.cache.size > CACHE_LIMIT) {
                const oldest = this.cache.keys().next().value;
                if (oldest === undefined) {
                    break;
                }
                this.cache.delete(oldest);
            }
        }
        return compileResult;
    }

    async compilePdf(source: string, bibliography?: string): Promise<TypstPdfResult> {
        await this.ensureWorker();
        const result = await this.request<{
            ok: boolean;
            pdf?: Uint8Array;
            diagnostics: TypstDiagnostic[];
            duration: number;
        }>({type: "compile", format: "pdf", source, bibliography});
        return {
            ok: Boolean(result.ok && result.pdf?.byteLength),
            pdf: result.pdf,
            diagnostics: result.diagnostics || [],
            duration: result.duration,
            backend: "wasm",
        };
    }

    clearCache() {
        this.cache.clear();
    }

    dispose() {
        this.rejectAll(new Error("插件已卸载。"));
        this.worker?.terminate();
        this.worker = null;
        this.ready = null;
        this.cache.clear();
        this.statusListeners.clear();
    }
}

export const wasmCompiler = new WasmTypstCompiler();
