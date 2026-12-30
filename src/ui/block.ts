import {typstCompiler} from "../compiler/client";
import type {TypstCompileResult} from "../constants";
import {openBlockLink} from "../siyuan/links";
import {formatDuration} from "../util";
import {loadingMarkup, renderDiagnostics, SvgPagesView} from "./render";

export interface BlockRendererHost {
    openStudio(blockId: string, line?: number): void;
    exportPdf(blockId: string, source: string): Promise<void>;
    notify(message: string, type?: "info" | "error"): void;
    /** Document title and optional per-block project folder. */
    projectContext: (blockId: string) => Promise<{title: string; projectDir?: string; bibliography?: string}>;
}

export interface CustomBlockRenderOptions {
    element: HTMLElement;
    content: string;
    setContent: (content: string) => boolean;
}

interface BlockView {
    element: HTMLElement;
    blockId: string;
    cleanup: () => void;
    recompile: () => void;
    updateSource: (source: string) => void;
}

const views = new Map<string, BlockView>();

function icon(name: string): string {
    return `<svg class="typst-icon" aria-hidden="true"><use xlink:href="#${name}"></use></svg>`;
}

function normalizeSource(value: string): string {
    return value.replace(/\r\n?/g, "\n").replace(/\n+$/g, "");
}

export function createBlockRenderer(host: BlockRendererHost) {
    return function renderTypstBlock(options: CustomBlockRenderOptions): () => void {
        const {element, content} = options;
        const blockElement = element.closest<HTMLElement>("[data-node-id]");
        const blockId = blockElement?.dataset.nodeId || "";
        let source = normalizeSource(content);

        let disposed = false;
        let pages: SvgPagesView | null = null;
        let requestToken = 0;

        element.classList.add("typst-block__mount");
        const root = document.createElement("div");
        root.className = "typst-block";
        root.dataset.blockId = blockId;
        root.innerHTML = `
            <div class="typst-block__toolbar">
                <div class="typst-block__meta">
                    <span class="typst-block__badge">Typst</span>
                    <span class="typst-block__status" data-role="status"></span>
                </div>
                <div class="typst-block__actions">
                    <button class="typst-block__button" data-action="edit" title="在 Typst 工作台编辑">${icon("iconEdit")}<span>编辑</span></button>
                    <button class="typst-block__button" data-action="export" title="导出 PDF">${icon("iconDownload")}<span>PDF</span></button>
                    <button class="typst-block__button typst-block__button--icon" data-action="refresh" title="重新编译">${icon("iconRefresh")}</button>
                </div>
            </div>
            <div class="typst-block__body" data-role="body"></div>
            <div class="typst-block__diagnostics" data-role="diagnostics" hidden></div>
        `;
        element.replaceChildren(root);

        const body = root.querySelector<HTMLElement>('[data-role="body"]')!;
        const status = root.querySelector<HTMLElement>('[data-role="status"]')!;
        const diagnosticsElement = root.querySelector<HTMLElement>('[data-role="diagnostics"]')!;

        status.textContent = "等待渲染";

        const setBusy = (text: string) => {
            body.innerHTML = loadingMarkup(text);
        };

        const showResult = (result: TypstCompileResult) => {
            diagnosticsElement.replaceChildren();
            if (!result.ok) {
                body.replaceChildren();
                status.textContent = "编译失败";
                status.classList.add("typst-block__status--error");
                renderDiagnostics(diagnosticsElement, result.diagnostics, (diagnostic) => {
                    host.openStudio(blockId, diagnostic.line);
                });
                const empty = document.createElement("div");
                empty.className = "typst-block__error-hint";
                empty.innerHTML = `<span>Typst 源码有错误。</span><button class="typst-block__error-action" type="button">打开编辑器</button>`;
                empty.querySelector("button")?.addEventListener("click", () => host.openStudio(blockId, result.diagnostics[0]?.line));
                body.append(empty);
                return;
            }
            status.classList.remove("typst-block__status--error");
            const backend = result.backend === "local" ? "本地" : "WASM";
            status.textContent = `${result.svg?.length || 0} 页 · ${formatDuration(result.duration)} · ${backend}`;
            pages?.destroy();
            pages = new SvgPagesView({onLinkClick: openBlockLink});
            pages.setPages(result.svg || []);
            body.replaceChildren(pages.element);
            if (result.diagnostics.length) {
                renderDiagnostics(diagnosticsElement, result.diagnostics, (diagnostic) => {
                    host.openStudio(blockId, diagnostic.line);
                });
            }
        };

        const compile = async () => {
            const token = ++requestToken;
            const compileSource = source;
            status.classList.remove("typst-block__status--error");
            if (!compileSource.trim()) {
                pages?.destroy();
                pages = null;
                diagnosticsElement.hidden = true;
                diagnosticsElement.replaceChildren();
                status.textContent = "空白 Typst 文档";
                const empty = document.createElement("div");
                empty.className = "typst-block__error-hint";
                empty.innerHTML = `<span>空白 Typst 文档</span><button class="typst-block__empty-action" type="button">开始编辑</button>`;
                empty.querySelector("button")?.addEventListener("click", () => host.openStudio(blockId));
                body.replaceChildren(empty);
                return;
            }
            setBusy("正在加载 Typst 引擎…");
            // The first compile in a session also downloads the wasm module and fonts.
            const unsubscribe = typstCompiler.onStatus(({detail}) => {
                if (!disposed && token === requestToken && !pages) {
                    setBusy(detail);
                }
            });
            try {
                const context: {title: string; projectDir?: string; bibliography?: string} = blockId
                    ? await host.projectContext(blockId).catch(() => ({title: "Typst"}))
                    : {title: "Typst"};
                const result = await typstCompiler.compileSvg(compileSource, {
                    blockId,
                    title: context.title,
                    projectDir: context.projectDir,
                    bibliography: context.bibliography,
                });
                if (disposed || token !== requestToken) {
                    return;
                }
                showResult(result);
            } catch (error) {
                if (disposed || token !== requestToken) {
                    return;
                }
                status.textContent = "引擎错误";
                status.classList.add("typst-block__status--error");
                const errorBox = document.createElement("div");
                errorBox.className = "typst-block__error-hint";
                const message = document.createElement("span");
                message.textContent = error instanceof Error ? error.message : String(error);
                errorBox.append(message);
                body.replaceChildren(errorBox);
            } finally {
                unsubscribe();
            }
        };

        root.querySelector('[data-action="edit"]')?.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            host.openStudio(blockId);
        });
        root.querySelector('[data-action="export"]')?.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            void host.exportPdf(blockId, source);
        });
        root.querySelector('[data-action="refresh"]')?.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            void compile();
        });
        root.querySelector(".typst-block__body")?.addEventListener("dblclick", (event) => {
            if ((event.target as HTMLElement).closest(".typst-page")) {
                host.openStudio(blockId);
            }
        });

        void compile();

        const cleanup = () => {
            if (disposed) {
                return;
            }
            disposed = true;
            requestToken += 1;
            pages?.destroy();
            pages = null;
            element.classList.remove("typst-block__mount");
            root.remove();
        };
        const updateSource = (nextSource: string) => {
            const normalized = normalizeSource(nextSource);
            if (normalized === source) {
                return;
            }
            source = normalized;
            void compile();
        };
        if (blockId) {
            views.set(blockId, {element: root, blockId, cleanup, recompile: () => void compile(), updateSource});
        }
        return () => {
            if (blockId && views.get(blockId)?.cleanup === cleanup) {
                views.delete(blockId);
            }
            cleanup();
        };
    };
}

export function refreshTypstBlock(blockId: string, source?: string) {
    const view = views.get(blockId);
    if (!view) {
        return;
    }
    if (source === undefined) {
        view.recompile();
    } else {
        view.updateSource(source);
    }
}

export function hasTypstBlockView(blockId: string): boolean {
    return views.has(blockId);
}
