import {
    Dialog,
    Menu,
    Plugin,
    Setting,
    getFrontend,
    openTab,
    showMessage,
    type Custom,
    type ICommandContext,
    type Protyle,
} from "siyuan";
import "./index.scss";
import {typstCompiler} from "./compiler/client";
import {
    CUSTOM_BLOCK_INFO,
    CUSTOM_BLOCK_TYPE,
    DEFAULT_CONFIG,
    LEGACY_CUSTOM_BLOCK_INFO,
    PLUGIN_NAME,
    STORAGE_NAME,
    STUDIO_TAB_TYPE,
    type TypstConfig,
} from "./constants";
import {getNodeModules} from "./compiler/local";
import {tinymistManager} from "./editor/tinymist";
import {createBlockRenderer, refreshTypstBlock} from "./ui/block";
import {DirectoryTree} from "./ui/directory-tree";
import {mountStudio, type StudioHandle, type StudioHost} from "./ui/studio";
import {currentNotebookId, editorContext, isReadonly} from "./siyuan/context";
import {
    createDocByParent,
    getBlockAttrs,
    getBlockInfo,
    getFirstTypstCustomBlockId,
    getTypstCustomBlockIds,
    insertBlockMarkdown,
    querySql,
    setBlockAttrs,
    updateBlockMarkdown,
} from "./siyuan/api";
import {buildCustomBlockMarkdown, directoryPathFromDocPath, parentIdFromDirectoryPath} from "./siyuan/markdown";
import {sanitizeFileName} from "./util";

const TYPST_ICON = `<symbol id="iconTypst" viewBox="0 0 32 32">
<path d="M5.5 6.5h21a1 1 0 0 1 1 1v4a1 1 0 0 1-2 0V8.5H17v17h3.5a1 1 0 0 1 0 2h-9a1 1 0 0 1 0-2H15v-17H6.5v3a1 1 0 0 1-2 0v-4a1 1 0 0 1 1-1z"/>
</symbol>`;

const studios = new WeakMap<Custom, StudioHandle>();
const pendingLines = new Map<string, number>();

export default class TypstPlugin extends Plugin {
    private config: TypstConfig = {...DEFAULT_CONFIG};
    private mobile = false;
    private refreshLocalStatus?: () => void;
    private refreshTinymistStatus?: () => void;

    async onload() {
        this.mobile = getFrontend().includes("mobile");
        this.config = {...DEFAULT_CONFIG, ...(this.data?.[STORAGE_NAME] || {})};
        this.migrateLegacySettings();
        typstCompiler.configure({
            engine: this.config.engine,
            typstPath: this.config.typstPath,
            projectRoot: "",
            keepProjectPdf: false,
        });
        tinymistManager.configure({
            enabled: this.config.tinymistEnabled,
            executable: this.config.tinymistPath,
        });
        this.addIcons(TYPST_ICON);

        const host: StudioHost = {
            config: this.config,
            notify: (message, type) => this.notify(message, type),
            isReadonly,
            onSaved: (blockId, source) => refreshTypstBlock(blockId, source),
        };

        this.customBlockRenders[CUSTOM_BLOCK_TYPE] = {
            render: createBlockRenderer({
                openStudio: (blockId, line) => void this.openStudio(blockId, line),
                exportPdf: (blockId, source) => this.exportPdf(blockId, source),
                notify: (message, type) => this.notify(message, type),
                projectContext: (blockId) => this.blockProjectContext(blockId),
            }),
        };

        const studioFactory = this.addTab({
            type: STUDIO_TAB_TYPE,
            init(this: Custom) {
                const blockId = String(this.data?.blockId || "");
                if (!blockId) {
                    this.element.innerHTML = `<div class="typst-studio__empty">缺少要编辑的 Typst 块。</div>`;
                    return;
                }
                const line = pendingLines.get(blockId);
                if (line) {
                    pendingLines.delete(blockId);
                }
                const handle = mountStudio(this.element as HTMLElement, blockId, host, line);
                studios.set(this, handle);
            },
            beforeDestroy(this: Custom) {
                void studios.get(this)?.flush();
            },
            destroy(this: Custom) {
                studios.get(this)?.destroy();
                studios.delete(this);
            },
        });
        if (studioFactory) {
            // Old studio tabs were persisted with the pre-0.4.0 model type.
            this.models[`siyuan-typst${STUDIO_TAB_TYPE}`] = studioFactory;
        }

        this.addTopBar({
            icon: "iconTypst",
            title: this.i18n.pluginName || "Typst",
            position: "right",
            callback: (event) => this.showMenu(event),
        });

        this.addToolbarItem({
            name: "typst-insert-block",
            icon: "iconTypst",
            tip: this.i18n.insertBlock || "插入 Typst 块",
            click: (protyle: Protyle) => void this.insertTypstBlock(protyle),
        });

        this.addCommand({
            langKey: "insertTypstBlock",
            langText: this.i18n.insertBlock || "插入 Typst 块",
            execute: (context: ICommandContext) => {
                void this.insertTypstBlock(context.protyle?.getInstance());
            },
        });

        this.addCommand({
            langKey: "createTypstDoc",
            langText: this.i18n.createDoc || "新建 Typst 文档",
            execute: () => void this.createTypstDocument(),
        });

        this.addCommand({
            langKey: "openTypstStudio",
            langText: this.i18n.openStudio || "打开 Typst 工作台",
            execute: () => void this.openStudioForCurrentDoc(),
        });

        if (!this.mobile) {
            this.protyleSlash.push({
                id: "typst-block",
                filter: ["typst", "Typst", "typ", "tp"],
                html: `<div class="b3-list-item b3-list-item--narrow">
                    <svg class="b3-list-item__graphic"><use xlink:href="#iconTypst"></use></svg>
                    <span class="b3-list-item__text">${this.i18n.slashInsert || "Typst 文档块"}</span>
                </div>`,
                callback: (protyle: Protyle) => {
                    void this.insertTypstBlock(protyle);
                },
            });
        }

        this.initSetting();
        void this.migrateLegacyBlocks();
    }

    onunload() {
        typstCompiler.dispose();
        tinymistManager.dispose();
        pendingLines.clear();
    }

    onDataChanged() {
        Object.assign(this.config, DEFAULT_CONFIG, this.data?.[STORAGE_NAME] || {});
        typstCompiler.configure({
            engine: this.config.engine,
            typstPath: this.config.typstPath,
            projectRoot: "",
            keepProjectPdf: false,
        });
        tinymistManager.configure({
            enabled: this.config.tinymistEnabled,
            executable: this.config.tinymistPath,
        });
    }

    private notify(message: string, type: "info" | "error" = "info") {
        showMessage(message, type === "error" ? 6000 : 2500, type);
    }

    private migrateLegacySettings() {
        const existing = this.data?.[STORAGE_NAME];
        if (existing && Object.keys(existing).length) {
            return;
        }
        const modules = getNodeModules();
        if (!modules) {
            return;
        }
        try {
            const workspace = (window.siyuan as unknown as {config?: {system?: {workspaceDir?: string}}})
                ?.config?.system?.workspaceDir;
            if (!workspace) {
                return;
            }
            const legacy = modules.path.join(workspace, "data", "storage", "petal", "siyuan-typst", STORAGE_NAME);
            if (!modules.fs.existsSync(legacy)) {
                return;
            }
            const parsed = JSON.parse(modules.fs.readFileSync(legacy, "utf8"));
            Object.assign(this.config, parsed);
            void this.saveData(STORAGE_NAME, this.config);
        } catch {
            // A missing or malformed legacy config simply leaves the defaults in place.
        }
    }

    private async migrateLegacyBlocks() {
        try {
            const rows = await querySql<{id: string; markdown: string}>(
                `select id, markdown from blocks where type = 'custom' and markdown like ';;;${LEGACY_CUSTOM_BLOCK_INFO}%'`,
            );
            let migrated = 0;
            for (const row of rows) {
                if (!row.markdown) {
                    continue;
                }
                const updated = row.markdown.replace(`;;;${LEGACY_CUSTOM_BLOCK_INFO}`, `;;;${CUSTOM_BLOCK_INFO}`);
                if (updated !== row.markdown) {
                    await updateBlockMarkdown(row.id, updated);
                    migrated++;
                }
            }
            if (migrated) {
                this.notify((this.i18n.migratedBlocks || "已迁移 ${count} 个旧 Typst 块。").replace("${count}", String(migrated)));
            }
        } catch {
            // Migration is best-effort; untouched blocks keep their original source.
        }
    }

    private async blockProjectContext(blockId: string): Promise<{title: string; bibliography?: string}> {
        try {
            const [info, attrs] = await Promise.all([
                getBlockInfo(blockId),
                getBlockAttrs(blockId),
            ]);
            return {
                title: info?.rootTitle || "Typst",
                bibliography: attrs["custom-typst-bibliography"] || "",
            };
        } catch {
            return {title: "Typst"};
        }
    }

    private async openStudio(blockId: string, line?: number): Promise<void> {
        if (!blockId) {
            this.notify(this.i18n.noBlock || "没有找到 Typst 块。", "error");
            return;
        }
        if (line) {
            pendingLines.set(blockId, line);
        }
        let title = "Typst";
        try {
            const info = await getBlockInfo(blockId);
            if (info?.rootTitle) {
                title = info.rootTitle;
            }
            if (info?.rootID) {
                const blockIds = await getTypstCustomBlockIds(info.rootID);
                if (blockIds.length > 1) {
                    const index = blockIds.indexOf(blockId);
                    if (index >= 0) {
                        title = `${title} · ${index + 1}`;
                    }
                }
            }
        } catch {
            // The block may be brand new and not indexed yet; the generic title is fine.
        }
        openTab({
            app: this.app,
            custom: {
                // SiYuan resolves the custom model by `pluginName + addTab type`, so this id
                // must match that exact string. Different `data` opens a second studio tab.
                id: `${PLUGIN_NAME}${STUDIO_TAB_TYPE}`,
                title: `Typst · ${title}`,
                icon: "iconTypst",
                data: {blockId},
            },
        });
        if (line) {
            window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent("typst:go-to-line", {detail: {blockId, line}}));
            }, 400);
        }
    }

    private async openStudioForCurrentDoc(): Promise<void> {
        const context = editorContext();
        if (!context) {
            this.notify(this.i18n.noEditor || "请先打开一个文档。", "error");
            return;
        }
        const block = context.protyle.protyle.element.querySelector<HTMLElement>(
            `[data-type="NodeCustomBlock"][data-info="${CUSTOM_BLOCK_INFO}"]`,
        );
        let blockId = block?.dataset.nodeId;
        if (!blockId) {
            blockId = await getFirstTypstCustomBlockId(context.docId);
        }
        if (!blockId) {
            this.notify(this.i18n.noTypstBlock || "当前文档没有 Typst 块。", "error");
            return;
        }
        await this.openStudio(blockId);
    }

    private async insertTypstBlock(protyle?: Protyle): Promise<void> {
        if (isReadonly()) {
            this.notify(this.i18n.readonly || "当前为只读模式。", "error");
            return;
        }
        const context = editorContext(protyle);
        if (!context) {
            this.notify(this.i18n.noEditor || "请先打开一个文档。", "error");
            return;
        }
        try {
            const markdown = buildCustomBlockMarkdown("");
            const blockId = await insertBlockMarkdown({
                data: markdown,
                parentID: context.docId,
                previousID: context.blockId && context.blockId !== context.docId ? context.blockId : undefined,
            });
            if (blockId) {
                window.setTimeout(() => void this.openStudio(blockId), 250);
            } else {
                this.notify(this.i18n.inserted || "已插入 Typst 块。");
            }
        } catch (error) {
            this.notify(error instanceof Error ? error.message : String(error), "error");
        }
    }

    private async currentCreateTarget(): Promise<{notebookId: string; path: string}> {
        const context = editorContext();
        if (!context) {
            return {notebookId: currentNotebookId(), path: "/"};
        }
        try {
            const info = await getBlockInfo(context.docId);
            if (info) {
                return {
                    notebookId: info.box || context.notebookId,
                    path: directoryPathFromDocPath(info.path),
                };
            }
        } catch {
            // Fall back to the notebook root when the current document is not indexed yet.
        }
        return {notebookId: context.notebookId || currentNotebookId(), path: "/"};
    }

    private async showCreateDocDialog(): Promise<{title: string; notebookId: string; path: string} | null> {
        const notebooks = (window.siyuan as unknown as {
            notebooks?: Array<{id: string; name: string; closed?: boolean}>
        })?.notebooks || [];
        const fallback = this.config.defaultNotebook
            ? {notebookId: this.config.defaultNotebook, path: this.config.defaultPath || "/"}
            : await this.currentCreateTarget();

        return new Promise((resolve) => {
            let settled = false;
            let directoryTree: DirectoryTree | null = null;
            const finish = (value: {title: string; notebookId: string; path: string} | null) => {
                if (settled) {
                    return;
                }
                settled = true;
                resolve(value);
            };
            const dialog = new Dialog({
                title: this.i18n.createDoc || "新建 Typst 文档",
                width: "500px",
                content: `<div class="b3-dialog__content">
                    <label class="fn__flex-column" style="gap:8px;margin-bottom:14px">
                        <span style="color:var(--b3-theme-on-surface-light);font-size:12px">${this.i18n.docTitle || "文档标题"}</span>
                        <input class="b3-text-field fn__block" data-role="title" placeholder="例如：线性代数笔记" value="未命名 Typst 文档">
                    </label>
                    <label class="fn__flex-column" style="gap:8px">
                        <span style="color:var(--b3-theme-on-surface-light);font-size:12px">${this.i18n.saveToNotebook || "保存位置"}</span>
                        <select class="b3-select fn__block" data-role="notebook"></select>
                        <div class="typst-directory-tree__host" data-role="directory-tree"></div>
                        <span style="color:var(--b3-theme-on-surface-light);font-size:11px">${this.i18n.saveToNotebookTip || "选择笔记本内的目录，根目录可直接创建。"}</span>
                    </label>
                </div>
                <div class="b3-dialog__action">
                    <button class="b3-button b3-button--cancel" data-role="cancel">${this.i18n.cancel || "取消"}</button>
                    <button class="b3-button b3-button--text" data-role="confirm">${this.i18n.confirm || "创建"}</button>
                </div>`,
                destroyCallback: () => {
                    directoryTree?.destroy();
                    finish(null);
                },
            });
            const input = dialog.element.querySelector<HTMLInputElement>('[data-role="title"]')!;
            const notebookSelect = dialog.element.querySelector<HTMLSelectElement>('[data-role="notebook"]')!;
            const treeHost = dialog.element.querySelector<HTMLElement>('[data-role="directory-tree"]')!;
            const openNotebooks = notebooks.filter((notebook) => !notebook.closed);
            openNotebooks.forEach((notebook) => {
                const option = document.createElement("option");
                option.value = notebook.id;
                option.textContent = notebook.name;
                notebookSelect.append(option);
            });
            if (fallback.notebookId && openNotebooks.some((notebook) => notebook.id === fallback.notebookId)) {
                notebookSelect.value = fallback.notebookId;
            } else if (!notebookSelect.value && openNotebooks[0]) {
                notebookSelect.value = openNotebooks[0].id;
            }

            let selectedPath = fallback.path || "/";
            directoryTree = new DirectoryTree({
                notebookId: notebookSelect.value,
                selectedPath,
                labels: {
                    root: this.i18n.rootDirectory || "根目录",
                    loading: this.i18n.loadingDirectory || "正在加载目录…",
                    empty: this.i18n.emptyDirectory || "当前目录下没有子目录。",
                },
                onChange: (path) => {
                    selectedPath = path;
                },
            });
            treeHost.append(directoryTree.element);
            notebookSelect.addEventListener("change", () => {
                selectedPath = "/";
                void directoryTree?.setNotebook(notebookSelect.value, "/");
            });

            const confirm = () => {
                const value = input.value.trim() || "未命名 Typst 文档";
                finish({title: value, notebookId: notebookSelect.value, path: selectedPath});
                dialog.destroy();
            };
            dialog.element.querySelector('[data-role="cancel"]')?.addEventListener("click", () => {
                finish(null);
                dialog.destroy();
            });
            dialog.element.querySelector('[data-role="confirm"]')?.addEventListener("click", confirm);
            input.addEventListener("keydown", (event) => {
                if (event.key === "Enter") {
                    event.preventDefault();
                    confirm();
                }
            });
            window.setTimeout(() => {
                input.focus();
                input.select();
            }, 60);
        });
    }

    private async createTypstDocument(): Promise<void> {
        if (isReadonly()) {
            this.notify(this.i18n.readonly || "当前为只读模式。", "error");
            return;
        }
        const options = await this.showCreateDocDialog();
        if (!options) {
            return;
        }
        if (!options.notebookId) {
            this.notify(this.i18n.noNotebook || "请先选择一个笔记本。", "error");
            return;
        }
        try {
            const markdown = buildCustomBlockMarkdown("");
            const docId = await createDocByParent({
                notebook: options.notebookId,
                parentID: parentIdFromDirectoryPath(options.path),
                title: options.title,
                markdown,
            });
            await setBlockAttrs(docId, {
                "custom-typst-doc": "1",
                "custom-typst-version": "1",
            });
            openTab({app: this.app, doc: {id: docId}});
            const blockId = await this.waitForCustomBlock(docId);
            if (blockId) {
                window.setTimeout(() => void this.openStudio(blockId), 500);
            } else {
                this.notify(this.i18n.createdOpenManually || "文档已创建。点击文档中的 Typst 块即可打开工作台。");
            }
        } catch (error) {
            this.notify(error instanceof Error ? error.message : String(error), "error");
        }
    }

    private async waitForCustomBlock(docId: string): Promise<string | undefined> {
        // A freshly created document is indexed asynchronously. Poll long enough for the
        // database index to catch up, then fall back to letting the user press "编辑".
        for (let attempt = 0; attempt < 40; attempt++) {
            const blockId = await getFirstTypstCustomBlockId(docId);
            if (blockId) {
                return blockId;
            }
            await new Promise((resolve) => window.setTimeout(resolve, 250));
        }
        return undefined;
    }

    private async exportPdf(blockId: string, source: string): Promise<void> {
        if (!source.trim()) {
            this.notify(this.i18n.emptySource || "Typst 源码为空。", "error");
            return;
        }
        this.notify(this.i18n.exporting || "正在导出 PDF…");
        try {
            const context = await this.blockProjectContext(blockId);
            const result = await typstCompiler.compilePdf(source, {
                blockId,
                title: context.title,
                bibliography: context.bibliography,
            });
            if (!result.ok || !result.pdf) {
                const message = result.diagnostics.find((item) => item.severity === "error")?.message;
                this.notify(message ? `PDF 导出失败：${message}` : (this.i18n.exportFailed || "PDF 导出失败。"), "error");
                return;
            }
            const name = sanitizeFileName(context.title || "typst");
            const blob = new Blob([result.pdf as unknown as BlobPart], {type: "application/pdf"});
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `${name}.pdf`;
            document.body.append(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
            this.notify(this.i18n.exported || "PDF 已导出。");
        } catch (error) {
            this.notify(error instanceof Error ? error.message : String(error), "error");
        }
    }

    private showMenu(event: MouseEvent): void {
        const menu = new Menu("typstPluginMenu");
        menu.addItem({
            icon: "iconTypst",
            label: this.i18n.insertBlock || "插入 Typst 块",
            click: () => void this.insertTypstBlock(),
        });
        menu.addItem({
            icon: "iconAdd",
            label: this.i18n.createDoc || "新建 Typst 文档",
            click: () => void this.createTypstDocument(),
        });
        menu.addItem({
            icon: "iconEdit",
            label: this.i18n.openStudio || "打开 Typst 工作台",
            click: () => void this.openStudioForCurrentDoc(),
        });
        menu.addSeparator();
        menu.addItem({
            icon: "iconSettings",
            label: this.i18n.settings || "设置",
            click: () => this.openSetting(),
        });
        const rect = (event.target as HTMLElement).getBoundingClientRect();
        menu.open({x: rect.left, y: rect.bottom});
    }

    openSetting(): void {
        super.openSetting();
        window.setTimeout(() => this.refreshLocalStatus?.(), 200);
        window.setTimeout(() => this.refreshTinymistStatus?.(), 200);
    }

    private initSetting() {
        let autoCompile!: HTMLInputElement;
        let autoSave!: HTMLInputElement;
        let autoCompileDelay!: HTMLInputElement;
        let autoSaveDelay!: HTMLInputElement;
        let defaultZoom!: HTMLInputElement;
        let showLineNumbers!: HTMLInputElement;
        let defaultNotebookSelect!: HTMLSelectElement;
        let defaultPath = "/";
        let defaultDirectoryTree: DirectoryTree | null = null;
        let fontSize!: HTMLInputElement;
        let previewWidth!: HTMLInputElement;
        let engineSelect!: HTMLSelectElement;
        let typstPathInput!: HTMLInputElement;
        let localStatus!: HTMLElement;
        let tinymistEnabled!: HTMLInputElement;
        let tinymistPathInput!: HTMLInputElement;
        let tinymistStatus!: HTMLElement;
        const updateLocalStatus = async (force: boolean) => {
            if (!localStatus) {
                return;
            }
            localStatus.textContent = this.i18n.detecting || "检测中…";
            localStatus.dataset.kind = "muted";
            const info = await typstCompiler.detectLocal(force);
            if (info.available) {
                localStatus.textContent = `${this.i18n.localFound || "已找到"} ${info.version || "typst"} · ${info.path}`;
                localStatus.dataset.kind = "ok";
            } else {
                localStatus.textContent = info.error || (this.i18n.localNotFound || "未找到本地 Typst。");
                localStatus.dataset.kind = "error";
            }
        };
        this.refreshLocalStatus = () => void updateLocalStatus(false);
        const updateTinymistStatus = async (force: boolean) => {
            if (!tinymistStatus || !tinymistEnabled || !tinymistPathInput) {
                return;
            }
            tinymistManager.configure({
                enabled: tinymistEnabled.checked,
                executable: tinymistPathInput.value.trim(),
            });
            tinymistStatus.textContent = this.i18n.detecting || "检测中…";
            tinymistStatus.dataset.kind = "muted";
            const info = await tinymistManager.detect(force);
            if (info.available) {
                tinymistStatus.textContent = `${this.i18n.localFound || "已找到"} ${info.version || "tinymist"} · ${info.path}`;
                tinymistStatus.dataset.kind = "ok";
            } else {
                tinymistStatus.textContent = info.error || (this.i18n.tinymistNotFound || "未找到 TinyMist。");
                tinymistStatus.dataset.kind = "error";
            }
        };
        this.refreshTinymistStatus = () => void updateTinymistStatus(false);
        this.setting = new Setting({
            confirmCallback: () => {
                Object.assign(this.config, {
                    autoCompile: autoCompile.checked,
                    autoSave: autoSave.checked,
                    autoCompileDelay: Math.min(5000, Math.max(100, Number(autoCompileDelay.value) || 450)),
                    autoSaveDelay: Math.min(10000, Math.max(200, Number(autoSaveDelay.value) || 1200)),
                    defaultZoom: Math.min(2, Math.max(0.4, Number(defaultZoom.value) || 1)),
                    showLineNumbers: showLineNumbers.checked,
                    editorFontSize: Math.min(24, Math.max(11, Number(fontSize.value) || 14)),
                    previewMaxWidth: Math.min(1600, Math.max(480, Number(previewWidth.value) || 900)),
                    engine: engineSelect.value as TypstConfig["engine"],
                    typstPath: typstPathInput.value.trim(),
                    tinymistEnabled: tinymistEnabled.checked,
                    tinymistPath: tinymistPathInput.value.trim(),
                    defaultNotebook: defaultNotebookSelect.value,
                    defaultPath,
                });
                typstCompiler.configure({
                    engine: this.config.engine,
                    typstPath: this.config.typstPath,
                    projectRoot: "",
                    keepProjectPdf: false,
                });
                tinymistManager.configure({
                    enabled: this.config.tinymistEnabled,
                    executable: this.config.tinymistPath,
                });
                void this.saveData(STORAGE_NAME, this.config);
            },
        });
        this.setting.addItem({
            title: this.i18n.settingEngine || "编译引擎",
            description: this.i18n.settingEngineTip || "自动会优先使用本地 Typst CLI（支持包与系统字体）；未找到时回退到内置 WebAssembly。",
            createActionElement: () => {
                engineSelect = document.createElement("select");
                engineSelect.className = "b3-select fn__size200";
                const options: Array<[TypstConfig["engine"], string]> = [
                    ["auto", this.i18n.engineAuto || "自动（优先本地）"],
                    ["local", this.i18n.engineLocal || "本地 Typst CLI"],
                    ["wasm", this.i18n.engineWasm || "内置 WebAssembly"],
                ];
                options.forEach(([value, label]) => {
                    const option = document.createElement("option");
                    option.value = value;
                    option.textContent = label;
                    engineSelect.append(option);
                });
                engineSelect.value = this.config.engine;
                return engineSelect;
            },
        });
        this.setting.addItem({
            title: this.i18n.settingTypstPath || "Typst 可执行文件",
            description: this.i18n.settingTypstPathTip || "留空自动查找 PATH 和常见安装位置；也可以填写 typst.exe 的完整路径。",
            createActionElement: () => {
                typstPathInput = document.createElement("input");
                typstPathInput.className = "b3-text-field fn__block";
                typstPathInput.placeholder = "typst / C:\\path\\to\\typst.exe";
                typstPathInput.value = this.config.typstPath;
                return typstPathInput;
            },
        });
        this.setting.addItem({
            title: this.i18n.settingTinymist || "TinyMist 语言服务",
            description: this.i18n.settingTinymistTip || "启用 Typst 语言服务，提供语义高亮、诊断、补全、Hover 文档和签名提示。",
            createActionElement: () => {
                tinymistEnabled = document.createElement("input");
                tinymistEnabled.type = "checkbox";
                tinymistEnabled.className = "b3-switch fn__flex-center";
                tinymistEnabled.checked = this.config.tinymistEnabled;
                return tinymistEnabled;
            },
        });
        this.setting.addItem({
            title: this.i18n.settingTinymistPath || "TinyMist 可执行文件",
            description: this.i18n.settingTinymistPathTip || "留空自动查找 PATH 和常见安装位置；也可以填写 tinymist 可执行文件的完整路径。",
            createActionElement: () => {
                tinymistPathInput = document.createElement("input");
                tinymistPathInput.className = "b3-text-field fn__block";
                tinymistPathInput.placeholder = "tinymist / C:\\path\\to\\tinymist.exe";
                tinymistPathInput.value = this.config.tinymistPath;
                return tinymistPathInput;
            },
        });
        this.setting.addItem({
            title: this.i18n.settingTinymistStatus || "TinyMist 状态",
            description: this.i18n.settingTinymistStatusTip || "TinyMist 仅在桌面端可用；未安装时自动使用内置语法高亮。",
            actionElement: (() => {
                const row = document.createElement("div");
                row.className = "fn__flex";
                row.style.gap = "8px";
                row.style.alignItems = "center";
                const button = document.createElement("button");
                button.className = "b3-button b3-button--outline";
                button.textContent = this.i18n.detect || "检测";
                button.addEventListener("click", () => void updateTinymistStatus(true));
                tinymistStatus = document.createElement("span");
                tinymistStatus.className = "typst-setting-status";
                tinymistStatus.dataset.kind = "muted";
                tinymistStatus.textContent = this.i18n.notDetected || "尚未检测";
                row.append(button, tinymistStatus);
                return row;
            })(),
        });
        this.setting.addItem({
            title: this.i18n.settingDefaultNotebook || "默认保存目录",
            description: this.i18n.settingDefaultNotebookTip || "选择默认笔记本和内部目录；留空时使用当前笔记本。",
            createActionElement: () => {
                defaultDirectoryTree?.destroy();
                defaultPath = this.config.defaultPath || "/";
                const wrapper = document.createElement("div");
                wrapper.className = "typst-directory-setting";
                defaultNotebookSelect = document.createElement("select");
                defaultNotebookSelect.className = "b3-select fn__block";
                const current = document.createElement("option");
                current.value = "";
                current.textContent = this.i18n.currentNotebook || "当前笔记本";
                defaultNotebookSelect.append(current);
                const notebooks = (window.siyuan as unknown as {
                    notebooks?: Array<{id: string; name: string; closed?: boolean}>
                })?.notebooks || [];
                notebooks.filter((notebook) => !notebook.closed).forEach((notebook) => {
                    const option = document.createElement("option");
                    option.value = notebook.id;
                    option.textContent = notebook.name;
                    defaultNotebookSelect.append(option);
                });
                defaultNotebookSelect.value = this.config.defaultNotebook || "";
                const treeHost = document.createElement("div");
                treeHost.className = "typst-directory-tree__host";
                treeHost.hidden = !defaultNotebookSelect.value;
                defaultNotebookSelect.addEventListener("change", () => {
                    defaultPath = "/";
                    treeHost.hidden = !defaultNotebookSelect.value;
                    void defaultDirectoryTree?.setNotebook(defaultNotebookSelect.value, "/");
                });
                defaultDirectoryTree = new DirectoryTree({
                    notebookId: defaultNotebookSelect.value,
                    selectedPath: defaultPath,
                    labels: {
                        root: this.i18n.rootDirectory || "根目录",
                        loading: this.i18n.loadingDirectory || "正在加载目录…",
                        empty: this.i18n.emptyDirectory || "当前目录下没有子目录。",
                    },
                    onChange: (path) => {
                        defaultPath = path;
                    },
                });
                treeHost.append(defaultDirectoryTree.element);
                wrapper.append(defaultNotebookSelect, treeHost);
                return wrapper;
            },
        });
        this.setting.addItem({
            title: this.i18n.settingLocalStatus || "本地 Typst 状态",
            description: this.i18n.settingLocalStatusTip || "本地 Typst 支持完整包、系统字体和 CLI 行为；浏览器中不可用。",
            actionElement: (() => {
                const row = document.createElement("div");
                row.className = "fn__flex";
                row.style.gap = "8px";
                row.style.alignItems = "center";
                const button = document.createElement("button");
                button.className = "b3-button b3-button--outline";
                button.textContent = this.i18n.detect || "检测";
                button.addEventListener("click", () => void updateLocalStatus(true));
                localStatus = document.createElement("span");
                localStatus.className = "typst-setting-status";
                localStatus.dataset.kind = "muted";
                localStatus.textContent = this.i18n.notDetected || "尚未检测";
                row.append(button, localStatus);
                return row;
            })(),
        });
        this.setting.addItem({
            title: this.i18n.settingAutoCompile || "输入时自动编译",
            description: this.i18n.settingAutoCompileTip || "停止输入约 0.5 秒后刷新预览。",
            createActionElement: () => {
                autoCompile = document.createElement("input");
                autoCompile.type = "checkbox";
                autoCompile.className = "b3-switch fn__flex-center";
                autoCompile.checked = this.config.autoCompile;
                return autoCompile;
            },
        });
        this.setting.addItem({
            title: this.i18n.settingAutoSave || "自动保存",
            description: this.i18n.settingAutoSaveTip || "停止输入约 1.2 秒后写回思源块。",
            createActionElement: () => {
                autoSave = document.createElement("input");
                autoSave.type = "checkbox";
                autoSave.className = "b3-switch fn__flex-center";
                autoSave.checked = this.config.autoSave;
                return autoSave;
            },
        });
        this.setting.addItem({
            title: this.i18n.settingAutoCompileDelay || "自动编译延迟",
            description: this.i18n.settingAutoCompileDelayTip || "停止输入后等待多少毫秒再编译（100–5000）。",
            createActionElement: () => {
                autoCompileDelay = document.createElement("input");
                autoCompileDelay.type = "number";
                autoCompileDelay.min = "100";
                autoCompileDelay.max = "5000";
                autoCompileDelay.step = "50";
                autoCompileDelay.className = "b3-text-field fn__size200";
                autoCompileDelay.value = String(this.config.autoCompileDelay);
                return autoCompileDelay;
            },
        });
        this.setting.addItem({
            title: this.i18n.settingAutoSaveDelay || "自动保存延迟",
            description: this.i18n.settingAutoSaveDelayTip || "停止输入后等待多少毫秒再写回思源块（200–10000）。",
            createActionElement: () => {
                autoSaveDelay = document.createElement("input");
                autoSaveDelay.type = "number";
                autoSaveDelay.min = "200";
                autoSaveDelay.max = "10000";
                autoSaveDelay.step = "100";
                autoSaveDelay.className = "b3-text-field fn__size200";
                autoSaveDelay.value = String(this.config.autoSaveDelay);
                return autoSaveDelay;
            },
        });
        this.setting.addItem({
            title: this.i18n.settingDefaultZoom || "默认预览缩放",
            description: this.i18n.settingDefaultZoomTip || "工作台打开时的预览缩放比例（0.4–2.0）。",
            createActionElement: () => {
                defaultZoom = document.createElement("input");
                defaultZoom.type = "number";
                defaultZoom.min = "0.4";
                defaultZoom.max = "2";
                defaultZoom.step = "0.1";
                defaultZoom.className = "b3-text-field fn__size200";
                defaultZoom.value = String(this.config.defaultZoom);
                return defaultZoom;
            },
        });
        this.setting.addItem({
            title: this.i18n.settingLineNumbers || "显示行号",
            description: this.i18n.settingLineNumbersTip || "在 Typst 源码编辑器中显示行号。",
            createActionElement: () => {
                showLineNumbers = document.createElement("input");
                showLineNumbers.type = "checkbox";
                showLineNumbers.className = "b3-switch fn__flex-center";
                showLineNumbers.checked = this.config.showLineNumbers;
                return showLineNumbers;
            },
        });
        this.setting.addItem({
            title: this.i18n.settingFontSize || "编辑器字号",
            description: this.i18n.settingFontSizeTip || "Typst 源码编辑器的字号（px）。",
            createActionElement: () => {
                fontSize = document.createElement("input");
                fontSize.type = "number";
                fontSize.min = "11";
                fontSize.max = "24";
                fontSize.className = "b3-text-field fn__size200";
                fontSize.value = String(this.config.editorFontSize);
                return fontSize;
            },
        });
        this.setting.addItem({
            title: this.i18n.settingPreviewWidth || "预览最大宽度",
            description: this.i18n.settingPreviewWidthTip || "工作台预览页面的最大宽度（px）。",
            createActionElement: () => {
                previewWidth = document.createElement("input");
                previewWidth.type = "number";
                previewWidth.min = "480";
                previewWidth.max = "1600";
                previewWidth.step = "20";
                previewWidth.className = "b3-text-field fn__size200";
                previewWidth.value = String(this.config.previewMaxWidth);
                return previewWidth;
            },
        });
        this.setting.addItem({
            title: this.i18n.clearCache || "清空编译缓存",
            description: this.i18n.clearCacheTip || "只清空本次会话的 SVG 缓存，不会删除任何笔记。",
            actionElement: (() => {
                const button = document.createElement("button");
                button.className = "b3-button b3-button--outline";
                button.textContent = this.i18n.clearCacheAction || "清空";
                button.addEventListener("click", () => {
                    typstCompiler.clearCache();
                    this.notify(this.i18n.cacheCleared || "编译缓存已清空。");
                });
                return button;
            })(),
        });
        this.setting.addItem({
            title: this.i18n.fontInfo || "字体",
            description: this.i18n.fontInfoTip || "内置 Noto Sans SC（中文）、Libertinus Serif（西文衬线）、New Computer Modern Math（数学）与 DejaVu Sans Mono（代码）。",
        });
    }
}
