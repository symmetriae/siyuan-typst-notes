import {Menu} from "siyuan";
import {typstCompiler} from "../compiler/client";
import type {TypstConfig, TypstDiagnostic} from "../constants";
import {createTypstEditor, type TypstEditorHandle} from "../editor/editor";
import {getBlockAttrs, getBlockInfo, getBlockKramdown, setBlockAttrs, updateBlockMarkdown} from "../siyuan/api";
import {buildCustomBlockMarkdown, parseCustomBlockKramdown, validateSource} from "../siyuan/markdown";
import {debounce, formatDuration, sanitizeFileName} from "../util";
import {loadingMarkup, renderDiagnostics, SvgPagesView} from "./render";

export interface StudioHost {
    config: TypstConfig;
    notify: (message: string, type?: "info" | "error") => void;
    isReadonly: () => boolean;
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
    let compileToken = 0;
    let saving = false;
    let saveQueued = false;
    let zoom = host.config.defaultZoom || 1;
    let projectPath = "";
    let projectDirOverride = "";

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
                    <button class="b3-button b3-button--outline typst-studio__action typst-studio__action--icon" data-action="project" title="项目文件夹">${icon("iconFolder")}</button>
                    <button class="b3-button b3-button--outline typst-studio__action typst-studio__action--icon" data-action="copy" title="复制源码">${icon("iconCopy")}</button>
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
            <footer class="typst-studio__footer">
                <span data-role="stats">准备中…</span>
                <span data-role="compile-state"></span>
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
    const pagesInfo = $("pages");
    const splitter = $("splitter");
    const sourcePane = container.querySelector<HTMLElement>(".typst-studio__source")!;
    const body = container.querySelector<HTMLElement>(".typst-studio__body")!;

    const setSaveState = (text: string, kind: "muted" | "dirty" | "ok" | "error" = "muted") => {
        savestate.textContent = text;
        savestate.dataset.kind = kind;
    };

    const updateProjectButton = () => {
        const button = container.querySelector<HTMLButtonElement>('[data-action="project"]');
        if (!button) {
            return;
        }
        button.hidden = false;
        button.title = projectPath ? `项目文件夹：${projectPath}` : "选择项目保存位置";
    };

    const ensureProjectPath = (): string => {
        if (!projectPath && typstCompiler.projectRootConfigured()) {
            projectPath = typstCompiler.projectDir({blockId, title}) || "";
        }
        updateProjectButton();
        return projectPath;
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
            ensureProjectPath();
            const result = await typstCompiler.compileSvg(source, {
                blockId,
                title,
                projectDir: projectDirOverride || undefined,
            });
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

    const save = async (): Promise<boolean> => {
        if (disposed || host.isReadonly() || !editor) {
            return false;
        }
        if (saving) {
            saveQueued = true;
            return false;
        }
        const value = editor.getValue();
        const invalid = validateSource(value);
        if (invalid) {
            setSaveState("无法保存", "error");
            host.notify(invalid, "error");
            return false;
        }
        saving = true;
        setSaveState("保存中…", "muted");
        try {
            await updateBlockMarkdown(blockId, buildCustomBlockMarkdown(value));
            if (projectDirOverride) {
                await setBlockAttrs(blockId, {"custom-typst-project": projectDirOverride});
                typstCompiler.setProjectDir(blockId, projectDirOverride);
            }
            typstCompiler.syncProjectSource(value, {
                blockId,
                title,
                projectDir: projectDirOverride || undefined,
            });
            savedSource = value;
            setSaveState("已保存", "ok");
            return true;
        } catch (error) {
            setSaveState("保存失败", "error");
            host.notify(error instanceof Error ? error.message : String(error), "error");
            return false;
        } finally {
            saving = false;
            if (saveQueued) {
                saveQueued = false;
                void save();
            }
        }
    };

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
            ensureProjectPath();
            const result = await typstCompiler.compilePdf(source, {
                blockId,
                title,
                projectDir: projectDirOverride || undefined,
            });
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

    const chooseProjectDir = async () => {
        try {
            const dir = await typstCompiler.pickFolder();
            if (!dir) {
                return;
            }
            projectDirOverride = dir;
            projectPath = dir;
            typstCompiler.setProjectDir(blockId, dir);
            await setBlockAttrs(blockId, {"custom-typst-project": dir});
            updateProjectButton();
            scheduleCompile.cancel();
            void compile();
            host.notify(`项目位置已设为：${dir}`);
        } catch (error) {
            host.notify(error instanceof Error ? error.message : String(error), "error");
        }
    };

    const resetProjectDir = async () => {
        projectDirOverride = "";
        projectPath = "";
        typstCompiler.setProjectDir(blockId, null);
        try {
            await setBlockAttrs(blockId, {"custom-typst-project": ""});
        } catch {
            // The in-memory override is already cleared.
        }
        ensureProjectPath();
        updateProjectButton();
        scheduleCompile.cancel();
        void compile();
    };

    const bindAction = (action: string, handler: (event: MouseEvent) => void) => {
        container.querySelectorAll<HTMLElement>(`[data-action="${action}"]`).forEach((element) => {
            element.addEventListener("click", (event) => {
                event.preventDefault();
                handler(event);
            });
        });
    };

    bindAction("save", () => void save());
    bindAction("export", () => void exportPdf());
    bindAction("project", (event) => {
        const menu = new Menu("typstProjectMenu");
        const target = ensureProjectPath();
        if (target) {
            menu.addItem({
                icon: "iconFolder",
                label: "打开项目文件夹",
                click: () => {
                    void typstCompiler.openPath(target).catch((error) => {
                        host.notify(error instanceof Error ? error.message : String(error), "error");
                    });
                },
            });
        }
        menu.addItem({
            icon: "iconEdit",
            label: "选择项目位置…",
            click: () => void chooseProjectDir(),
        });
        if (projectDirOverride) {
            menu.addItem({
                icon: "iconRefresh",
                label: "恢复全局项目位置",
                click: () => void resetProjectDir(),
            });
        }
        const rect = (event.target as HTMLElement).getBoundingClientRect();
        menu.open({x: rect.left, y: rect.bottom});
    });
    bindAction("copy", () => {
        if (!editor) {
            return;
        }
        void navigator.clipboard.writeText(editor.getValue()).then(
            () => host.notify("源码已复制。"),
            () => host.notify("复制失败，请检查剪贴板权限。", "error"),
        );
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
            title = info?.rootTitle || "Typst";
            projectDirOverride = attrs["custom-typst-project"] || "";
            if (projectDirOverride) {
                typstCompiler.setProjectDir(blockId, projectDirOverride);
                projectPath = projectDirOverride;
            }
            titleElement.textContent = title;
            subtitleElement.textContent = "Typst 工作台";
            editor = createTypstEditor({
                parent: editorElement,
                doc: source,
                readonly: host.isReadonly(),
                showLineNumbers: host.config.showLineNumbers,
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
            setStats();
            ensureProjectPath();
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
        flush: () => save(),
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
