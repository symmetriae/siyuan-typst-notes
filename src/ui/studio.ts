import {typstCompiler} from "../compiler/client";
import type {TypstConfig, TypstDiagnostic} from "../constants";
import {createTypstEditor, type TypstEditorHandle} from "../editor/editor";
import {getBlockAttrs, getBlockInfo, getBlockKramdown, setBlockAttrs, updateBlockMarkdown} from "../siyuan/api";
import {openBlockLink} from "../siyuan/links";
import {buildCustomBlockMarkdown, parseCustomBlockKramdown, validateSource} from "../siyuan/markdown";
import {createSerialQueue, debounce, formatDuration, sanitizeFileName} from "../util";
import {loadingMarkup, renderDiagnostics, SvgPagesView} from "./render";

export interface StudioHost {
    config: TypstConfig;
    notify: (message: string, type?: "info" | "error") => void;
    isReadonly: () => boolean;
    onSaved?: (blockId: string, source: string) => void;
}

export interface StudioHandle {
    destroy: () => void;
    focus: () => void;
    /** Persist the current source immediately, e.g. when the tab is about to close. */
    flush: () => Promise<boolean>;
}

function icon(name: string): string {
    return `<svg class="typst-icon" aria-hidden="true"><use xlink:href="#${name}"></use></svg>`;
}

export function mountStudio(
    container: HTMLElement,
    blockId: string,
    host: StudioHost,
    initialLine?: number,
): StudioHandle {
    let disposed = false;
    let editor: TypstEditorHandle | null = null;
    let pages: SvgPagesView | null = null;
    let source = "";
    let savedSource = "";
    let title = "Typst";
    let bibliography = "";
    let savedBibliography = "";
    let compileToken = 0;
    const saveQueue = createSerialQueue();
    let zoom = host.config.defaultZoom || 1;

    container.classList.add("typst-studio-host");
    container.style.setProperty("--typst-editor-font-size", `${host.config.editorFontSize || 14}px`);
    container.style.setProperty("--typst-preview-max", `${host.config.previewMaxWidth || 900}px`);
    container.innerHTML = `
        <div class="typst-studio">
            <header class="typst-studio__header">
                <div class="typst-studio__identity">
                    <span class="typst-studio__logo">T</span>
                    <div class="typst-studio__titles">
                        <div class="typst-studio__title" data-role="title">Typst</div>
                        <div class="typst-studio__subtitle" data-role="subtitle">Typst 工作台</div>
                    </div>
                </div>
                <div class="typst-studio__actions">
                    <span class="typst-studio__savestate" data-role="savestate">已保存</span>
                    <button class="b3-button b3-button--outline typst-studio__action" data-action="save">${icon("iconCheck")}<span>保存</span></button>
                    <button class="b3-button typst-studio__action" data-action="export">${icon("iconDownload")}<span>导出 PDF</span></button>
                    <button class="b3-button b3-button--outline typst-studio__action typst-studio__action--icon" data-action="copy" title="复制源码">${icon("iconCopy")}</button>
                    <button class="b3-button b3-button--outline typst-studio__action" data-action="block-reference" title="插入思源块引用">块引用</button>
                    <button class="b3-button b3-button--outline typst-studio__action" data-action="bibliography" title="编辑参考文献">文献</button>
                </div>
            </header>
            <div class="typst-studio__body">
                <section class="typst-studio__pane typst-studio__source">
                    <div class="typst-studio__pane-head">
                        <span>main.typ</span>
                        <span class="typst-studio__hint">Ctrl/⌘ + S 保存</span>
                    </div>
                    <div class="typst-editor" data-role="editor"></div>
                </section>
                <div class="typst-studio__splitter" data-role="splitter" title="拖动调整宽度"></div>
                <section class="typst-studio__pane typst-studio__preview">
                    <div class="typst-studio__pane-head">
                        <span>预览</span>
                        <div class="typst-studio__preview-actions">
                            <button class="typst-studio__tool" data-action="recompile" title="重新编译">${icon("iconRefresh")}</button>
                            <button class="typst-studio__tool" data-action="zoom-out" title="缩小">−</button>
                            <button class="typst-studio__tool" data-action="zoom-fit" title="适合宽度">适合</button>
                            <button class="typst-studio__tool" data-action="zoom-in" title="放大">+</button>
                        </div>
                    </div>
                    <div class="typst-studio__preview-body" data-role="preview"></div>
                    <div class="typst-studio__diagnostics" data-role="diagnostics" hidden></div>
                </section>
            </div>
            <div class="typst-bibliography" data-role="bibliography" hidden>
                <div class="typst-bibliography__panel">
                    <div class="typst-bibliography__head">
                        <strong>参考文献</strong>
                        <button class="typst-studio__tool" data-action="close-bibliography" title="关闭">×</button>
                    </div>
                    <textarea data-role="bibliography-input" spellcheck="false" placeholder="@article{key, title={Title}, author={Author}, year={2026}}"></textarea>
                    <div class="typst-bibliography__foot">
                        <span data-role="bibliography-status"></span>
                        <button class="b3-button b3-button--outline" data-action="save-bibliography">保存文献</button>
                    </div>
                </div>
            </div>
            <div class="typst-bibliography typst-block-reference" data-role="block-reference-dialog" hidden>
                <div class="typst-bibliography__panel typst-block-reference__panel">
                    <div class="typst-bibliography__head">
                        <strong>插入块引用</strong>
                        <button class="typst-studio__tool" data-action="close-block-reference" title="关闭">×</button>
                    </div>
                    <div class="typst-block-reference__form">
                        <label>块 ID
                            <input data-role="block-reference-id" placeholder="20260402153329-yantunq">
                        </label>
                        <label>锚文本（可选）
                            <input data-role="block-reference-anchor" placeholder="引用显示文字">
                        </label>
                        <span class="typst-block-reference__status" data-role="block-reference-status"></span>
                    </div>
                    <div class="typst-bibliography__foot">
                        <button class="b3-button b3-button--outline" data-action="cancel-block-reference">取消</button>
                        <button class="b3-button" data-action="confirm-block-reference">插入</button>
                    </div>
                </div>
            </div>
            <footer class="typst-studio__footer">
                <span data-role="stats">准备中…</span>
                <span data-role="compile-state"></span>
                <span data-role="lsp-state"></span>
                <span class="fn__flex-1"></span>
                <span data-role="pages"></span>
            </footer>
        </div>
    `;

    const $ = <T extends HTMLElement>(role: string) => container.querySelector<T>(`[data-role="${role}"]`)!;
    const titleElement = $("title");
    const subtitleElement = $("subtitle");
    const savestate = $("savestate");
    const editorElement = $("editor");
    const previewElement = $("preview");
    const diagnosticsElement = $("diagnostics");
    const stats = $("stats");
    const compileState = $("compile-state");
    const lspState = $("lsp-state");
    const pagesInfo = $("pages");
    const splitter = $("splitter");
    const bibliographyPanel = $("bibliography");
    const bibliographyInput = $<HTMLTextAreaElement>("bibliography-input");
    const bibliographyStatus = $("bibliography-status");
    const blockReferenceDialog = $("block-reference-dialog");
    const blockReferenceId = $<HTMLInputElement>("block-reference-id");
    const blockReferenceAnchor = $<HTMLInputElement>("block-reference-anchor");
    const blockReferenceStatus = $("block-reference-status");
    const sourcePane = container.querySelector<HTMLElement>(".typst-studio__source")!;
    const body = container.querySelector<HTMLElement>(".typst-studio__body")!;

    const setSaveState = (text: string, kind: "muted" | "dirty" | "ok" | "error" = "muted") => {
        savestate.textContent = text;
        savestate.dataset.kind = kind;
    };

    const setLspState = (text: string, kind: "muted" | "ok" | "error" = "muted") => {
        lspState.textContent = text;
        lspState.dataset.kind = kind;
    };

    const setStats = () => {
        if (!editor) {
            return;
        }
        const value = editor.getValue();
        const lines = value.split("\n").length;
        stats.textContent = `${lines} 行 · ${value.length} 字符`;
    };

    const showPreviewLoading = () => {
        previewElement.innerHTML = loadingMarkup("正在编译…");
    };

    const showDiagnostics = (diagnostics: TypstDiagnostic[]) => {
        renderDiagnostics(diagnosticsElement, diagnostics, (diagnostic) => {
            editor?.goToLine(diagnostic.line);
        });
    };

    const applyResult = (result: Awaited<ReturnType<typeof typstCompiler.compileSvg>>) => {
        if (disposed) {
            return;
        }
        const backend = result.backend === "local" ? "本地" : "WASM";
        compileState.textContent = result.ok
            ? `${backend} · ${result.cached ? "缓存命中" : formatDuration(result.duration)}`
            : "编译失败";
        showDiagnostics(result.diagnostics);
        if (!result.ok) {
            pages?.destroy();
            pages = null;
            previewElement.innerHTML = `<div class="typst-studio__empty">没有可显示的页面，请修正下方列出的错误。</div>`;
            pagesInfo.textContent = "";
            return;
        }
        pages?.destroy();
        pages = new SvgPagesView({
            onPageChange: (page, total) => {
                pagesInfo.textContent = total ? `${page} / ${total} 页` : "";
            },
            onLinkClick: openBlockLink,
        });
        pages.setPages(result.svg || []);
        pages.setZoom(zoom);
        previewElement.replaceChildren(pages.element);
    };

    const compile = async () => {
        if (disposed || !source.trim()) {
            previewElement.innerHTML = `<div class="typst-studio__empty">左侧输入 Typst 源码后，这里会显示排版结果。</div>`;
            return;
        }
        const token = ++compileToken;
        compileState.textContent = "编译中…";
        if (!pages) {
            showPreviewLoading();
        }
        try {
            const result = await typstCompiler.compileSvg(source, {blockId, title, bibliography});
            if (disposed || token !== compileToken) {
                return;
            }
            applyResult(result);
        } catch (error) {
            if (disposed || token !== compileToken) {
                return;
            }
            compileState.textContent = "编译失败";
            diagnosticsElement.hidden = false;
            diagnosticsElement.replaceChildren();
            const box = document.createElement("div");
            box.className = "typst-diagnostics typst-diagnostics--error";
            box.textContent = error instanceof Error ? error.message : String(error);
            diagnosticsElement.append(box);
            if (!pages) {
                previewElement.innerHTML = "";
            }
        }
    };

    const persist = async (value: string): Promise<boolean> => {
        const invalid = validateSource(value);
        if (invalid) {
            setSaveState("无法保存", "error");
            host.notify(invalid, "error");
            return false;
        }
        setSaveState("保存中…", "muted");
        try {
            await updateBlockMarkdown(blockId, buildCustomBlockMarkdown(value));
            // SiYuan rebuilds custom blocks from markdown on update and drops
            // custom-* attributes, so restore the bibliography after the write.
            if (bibliography) {
                await setBlockAttrs(blockId, {"custom-typst-bibliography": bibliography});
            }
            savedSource = value;
            const dirty = source !== value;
            setSaveState(dirty ? "未保存" : "已保存", dirty ? "dirty" : "ok");
            host.onSaved?.(blockId, value);
            await editor?.saveLsp().catch(() => undefined);
            return true;
        } catch (error) {
            setSaveState("保存失败", "error");
            host.notify(error instanceof Error ? error.message : String(error), "error");
            return false;
        }
    };

    // Queued saves use the captured source value so a flush can finish after the studio DOM is destroyed.
    const save = (): Promise<boolean> => saveQueue.run(async () => {
        if (host.isReadonly()) {
            return false;
        }
        const value = source;
        if (value === savedSource) {
            return true;
        }
        return persist(value);
    });

    const scheduleCompile = debounce(() => void compile(), host.config.autoCompileDelay || 450);
    const scheduleSave = debounce(() => void save(), host.config.autoSaveDelay || 1200);

    const updateDirtyState = () => {
        if (!editor) {
            return;
        }
        const dirty = editor.getValue() !== savedSource;
        if (!dirty) {
            setSaveState("已保存", "ok");
            return;
        }
        setSaveState("未保存", "dirty");
        if (host.config.autoCompile) {
            scheduleCompile();
        }
        if (host.config.autoSave) {
            scheduleSave();
        }
    };

    const exportPdf = async () => {
        if (!source.trim()) {
            host.notify("源码为空，无法导出。", "error");
            return;
        }
        const previous = compileState.textContent;
        compileState.textContent = "正在导出 PDF…";
        try {
            const result = await typstCompiler.compilePdf(source, {blockId, title, bibliography});
            if (!result.ok || !result.pdf) {
                showDiagnostics(result.diagnostics);
                host.notify("PDF 导出失败，请先修正源码错误。", "error");
                return;
            }
            const blob = new Blob([result.pdf as unknown as BlobPart], {type: "application/pdf"});
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `${sanitizeFileName(title)}.pdf`;
            document.body.append(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
            host.notify("PDF 已导出。");
        } catch (error) {
            host.notify(error instanceof Error ? error.message : String(error), "error");
        } finally {
            compileState.textContent = previous || "";
        }
    };

    const saveBibliography = async () => {
        if (host.isReadonly()) {
            return;
        }
        const value = bibliographyInput.value;
        bibliographyStatus.textContent = "保存中…";
        try {
            await setBlockAttrs(blockId, {"custom-typst-bibliography": value});
            bibliography = value;
            savedBibliography = value;
            editor?.updateLspBibliography(value);
            bibliographyStatus.textContent = "已保存";
            void compile();
        } catch (error) {
            bibliographyStatus.textContent = "保存失败";
            host.notify(error instanceof Error ? error.message : String(error), "error");
        }
    };

    const openBlockReferenceDialog = () => {
        if (!editor || host.isReadonly()) {
            return;
        }
        blockReferenceId.value = "";
        blockReferenceAnchor.value = "";
        blockReferenceStatus.textContent = "";
        blockReferenceDialog.hidden = false;
        blockReferenceId.focus();
    };

    const confirmBlockReference = () => {
        if (!editor || host.isReadonly()) {
            return;
        }
        const raw = blockReferenceId.value.trim();
        const direct = /^\(\(([0-9]{14}-[a-zA-Z0-9]+)(?:\s+"([^"]*)")?\)\)$/.exec(raw);
        const id = direct?.[1] || raw;
        if (!/^[0-9]{14}-[a-zA-Z0-9]+$/.test(id)) {
            blockReferenceStatus.textContent = "块 ID 格式不正确。";
            blockReferenceId.focus();
            return;
        }
        const anchor = (blockReferenceAnchor.value.trim() || direct?.[2] || "").replaceAll('"', "").trim();
        const text = anchor ? `((${id} "${anchor}"))` : `((${id}))`;
        const selection = editor.view.state.selection.main;
        editor.view.dispatch({
            changes: {from: selection.from, to: selection.to, insert: text},
            selection: {anchor: selection.from + text.length},
        });
        blockReferenceDialog.hidden = true;
        editor.view.focus();
    };

    const bindAction = (action: string, handler: () => void) => {
        container.querySelectorAll<HTMLElement>(`[data-action="${action}"]`).forEach((element) => {
            element.addEventListener("click", (event) => {
                event.preventDefault();
                handler();
            });
        });
    };

    bindAction("save", () => void save());
    bindAction("export", () => void exportPdf());
    bindAction("copy", () => {
        if (!editor) {
            return;
        }
        void navigator.clipboard.writeText(editor.getValue()).then(
            () => host.notify("源码已复制。"),
            () => host.notify("复制失败，请检查剪贴板权限。", "error"),
        );
    });
    bindAction("block-reference", openBlockReferenceDialog);
    bindAction("close-block-reference", () => {
        blockReferenceDialog.hidden = true;
    });
    bindAction("cancel-block-reference", () => {
        blockReferenceDialog.hidden = true;
    });
    bindAction("confirm-block-reference", confirmBlockReference);
    [blockReferenceId, blockReferenceAnchor].forEach((input) => {
        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                confirmBlockReference();
            } else if (event.key === "Escape") {
                event.preventDefault();
                blockReferenceDialog.hidden = true;
            }
        });
    });
    bindAction("bibliography", () => {
        bibliographyInput.value = bibliography;
        bibliographyStatus.textContent = bibliographyInput.value === savedBibliography ? "已保存" : "未保存";
        bibliographyPanel.hidden = false;
        bibliographyInput.focus();
    });
    bindAction("close-bibliography", () => {
        bibliographyPanel.hidden = true;
    });
    bindAction("save-bibliography", () => void saveBibliography());
    bibliographyInput.addEventListener("input", () => {
        bibliographyStatus.textContent = bibliographyInput.value === savedBibliography ? "已保存" : "未保存";
    });
    bindAction("recompile", () => void compile());
    bindAction("zoom-out", () => {
        zoom = Math.max(0.4, Math.round((zoom - 0.1) * 10) / 10);
        pages?.setZoom(zoom);
    });
    bindAction("zoom-in", () => {
        zoom = Math.min(2, Math.round((zoom + 0.1) * 10) / 10);
        pages?.setZoom(zoom);
    });
    bindAction("zoom-fit", () => {
        zoom = 1;
        pages?.setZoom(zoom);
    });

    const onSplitterDown = (event: PointerEvent) => {
        if (event.button !== 0) {
            return;
        }
        event.preventDefault();
        const rect = body.getBoundingClientRect();
        const move = (moveEvent: PointerEvent) => {
            const percent = ((moveEvent.clientX - rect.left) / rect.width) * 100;
            const clamped = Math.min(72, Math.max(24, percent));
            sourcePane.style.flexBasis = `${clamped}%`;
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            document.body.classList.remove("typst-studio--resizing");
        };
        document.body.classList.add("typst-studio--resizing");
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    };
    splitter.addEventListener("pointerdown", onSplitterDown);

    const load = async () => {
        previewElement.innerHTML = loadingMarkup("正在读取 Typst 源码…");
        try {
            const [kramdown, info, attrs] = await Promise.all([
                getBlockKramdown(blockId),
                getBlockInfo(blockId),
                getBlockAttrs(blockId),
            ]);
            if (disposed) {
                return;
            }
            source = parseCustomBlockKramdown(kramdown) ?? "";
            savedSource = source;
            bibliography = attrs["custom-typst-bibliography"] || "";
            savedBibliography = bibliography;
            bibliographyInput.value = bibliography;
            title = info?.rootTitle || "Typst";
            titleElement.textContent = title;
            subtitleElement.textContent = "Typst 工作台";
            setLspState(host.config.tinymistEnabled ? "TinyMist 检测中…" : "TinyMist 关闭");
            editor = createTypstEditor({
                parent: editorElement,
                doc: source,
                readonly: host.isReadonly(),
                showLineNumbers: host.config.showLineNumbers,
                tinymist: {
                    enabled: host.config.tinymistEnabled,
                    blockId,
                    bibliography,
                    onStatus: (status) => setLspState(
                        status.detail,
                        status.stage === "ready" ? "ok" : status.stage === "error" || status.stage === "unavailable" ? "error" : "muted",
                    ),
                },
                onChange: (value) => {
                    source = value;
                    updateDirtyState();
                    setStats();
                },
                onSave: () => {
                    void save().then((ok) => {
                        if (ok) {
                            scheduleCompile.cancel();
                            void compile();
                        }
                    });
                },
            });
            if (host.isReadonly()) {
                container.querySelectorAll<HTMLButtonElement>('[data-action="save"]').forEach((button) => {
                    button.disabled = true;
                });
                setSaveState("只读", "muted");
            }
            container.querySelectorAll<HTMLButtonElement>('[data-action="save-bibliography"]').forEach((button) => {
                button.disabled = host.isReadonly();
            });
            setStats();
            if (initialLine) {
                window.setTimeout(() => editor?.goToLine(initialLine), 50);
            }
            if (source.trim()) {
                void compile();
            } else {
                previewElement.innerHTML = `<div class="typst-studio__empty">左侧输入 Typst 源码后，这里会显示排版结果。</div>`;
            }
        } catch (error) {
            previewElement.replaceChildren();
            const empty = document.createElement("div");
            empty.className = "typst-studio__empty";
            empty.textContent = `无法读取该 Typst 块：${error instanceof Error ? error.message : String(error)}`;
            previewElement.append(empty);
        }
    };

    const onGoToLine = (event: Event) => {
        const detail = (event as CustomEvent<{blockId: string; line: number}>).detail;
        if (detail?.blockId === blockId) {
            editor?.goToLine(detail.line);
        }
    };
    window.addEventListener("typst:go-to-line", onGoToLine);

    void load();

    return {
        focus: () => editor?.focus(),
        flush: () => {
            scheduleSave.cancel();
            return save();
        },
        destroy: () => {
            disposed = true;
            scheduleCompile.cancel();
            scheduleSave.cancel();
            splitter.removeEventListener("pointerdown", onSplitterDown);
            window.removeEventListener("typst:go-to-line", onGoToLine);
            editor?.destroy();
            pages?.destroy();
            container.classList.remove("typst-studio-host");
            container.replaceChildren();
        },
    };
}
