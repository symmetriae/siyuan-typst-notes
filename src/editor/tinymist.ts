import type {ChildProcess} from "node:child_process";
import {getNodeModules, pluginFontsDir, type NodeModules} from "../compiler/local";
import {
    decodeSemanticTokens,
    encodeLspMessage,
    LspMessageParser,
    type LspCompletionItem,
    type LspDiagnostic,
    type LspHover,
    type LspMessage,
    type LspPosition,
    type LspSemanticTokens,
    type LspSignatureHelp,
    type SemanticToken,
} from "./lsp";

export interface TinyMistInfo {
    available: boolean;
    path: string;
    version: string;
    error?: string;
}

export type TinyMistStage = "disabled" | "unavailable" | "starting" | "ready" | "error";

export interface TinyMistStatus {
    stage: TinyMistStage;
    detail: string;
}

export interface TinyMistDocument {
    blockId: string;
    uri: string;
    version: number;
    text: string;
    bibliography?: string;
    refs: number;
}

interface PendingRequest {
    resolve: (value: unknown) => void;
    reject: (reason: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

const VERSION_TIMEOUT = 5_000;
const REQUEST_TIMEOUT = 20_000;
const TOKEN_TYPES = [
    "namespace", "type", "class", "enum", "interface", "struct", "typeParameter", "parameter",
    "variable", "property", "enumMember", "event", "function", "method", "macro", "label",
    "comment", "string", "keyword", "number", "regexp", "operator", "punctuation", "literal", "boolean",
];
const TOKEN_MODIFIERS = [
    "declaration", "definition", "readonly", "static", "deprecated", "abstract", "async",
    "modification", "documentation", "defaultLibrary",
];

export class TinyMistManager {
    private modules: NodeModules | null = null;
    private executable = "";
    private enabled = true;
    private info: TinyMistInfo | null = null;
    private detecting: Promise<TinyMistInfo> | null = null;
    private process: ChildProcess | null = null;
    private parser = new LspMessageParser();
    private pending = new Map<number, PendingRequest>();
    private sequence = 0;
    private ready: Promise<void> | null = null;
    private starting: Promise<void> | null = null;
    private lifecycle = 0;
    private rootDir = "";
    private rootUri = "";
    private stderr = "";
    private documents = new Map<string, TinyMistDocument>();
    private diagnosticListeners = new Map<string, Set<(diagnostics: LspDiagnostic[]) => void>>();
    private statusListeners = new Set<(status: TinyMistStatus) => void>();
    private tokenTypes = TOKEN_TYPES;
    private tokenModifiers = TOKEN_MODIFIERS;
    private disposed = false;

    constructor() {
        this.modules = getNodeModules();
    }

    configure(options: {enabled: boolean; executable: string}) {
        const pathChanged = options.executable.trim() !== this.executable;
        this.enabled = options.enabled;
        this.executable = options.executable.trim();
        if (pathChanged) {
            this.info = null;
            this.detecting = null;
            void this.stop();
        }
        if (!this.enabled) {
            void this.stop();
            this.emitStatus({stage: "disabled", detail: "TinyMist 已关闭"});
        }
    }

    getInfo(): TinyMistInfo | null {
        return this.info;
    }

    onStatus(listener: (status: TinyMistStatus) => void): () => void {
        this.statusListeners.add(listener);
        return () => this.statusListeners.delete(listener);
    }

    onDiagnostics(blockId: string, listener: (diagnostics: LspDiagnostic[]) => void): () => void {
        let listeners = this.diagnosticListeners.get(blockId);
        if (!listeners) {
            listeners = new Set();
            this.diagnosticListeners.set(blockId, listeners);
        }
        listeners.add(listener);
        return () => {
            listeners?.delete(listener);
            if (listeners?.size === 0) {
                this.diagnosticListeners.delete(blockId);
            }
        };
    }

    private emitStatus(status: TinyMistStatus) {
        this.statusListeners.forEach((listener) => listener(status));
    }

    private candidates(): string[] {
        const modules = this.modules;
        if (!modules) {
            return [];
        }
        const {fs, os, path} = modules;
        const home = (() => {
            try {
                return os.homedir();
            } catch {
                return "";
            }
        })();
        const env = (globalThis as unknown as {process?: {env?: Record<string, string | undefined>}}).process?.env || {};
        const values = [
            this.executable,
            "tinymist",
            env.TINYMIST_PATH || "",
            home ? path.join(home, ".cargo", "bin", "tinymist") : "",
            home ? path.join(home, ".tinymist", "bin", "tinymist.exe") : "",
            env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, "tinymist", "tinymist.exe") : "",
            "/usr/local/bin/tinymist",
            "/opt/homebrew/bin/tinymist",
            "/usr/bin/tinymist",
        ].filter(Boolean);
        const seen = new Set<string>();
        return values.filter((value) => {
            if (seen.has(value)) {
                return false;
            }
            seen.add(value);
            if (value === "tinymist") {
                return true;
            }
            return path.isAbsolute(value) ? fs.existsSync(value) : true;
        });
    }

    async detect(force = false): Promise<TinyMistInfo> {
        if (this.info && !force) {
            return this.info;
        }
        if (this.detecting) {
            return this.detecting;
        }
        const modules = this.modules;
        if (!modules) {
            this.info = {
                available: false,
                path: "",
                version: "",
                error: "TinyMist 仅在桌面端可用；浏览器端将使用内置语法高亮。",
            };
            return this.info;
        }
        this.detecting = this.detectInternal().finally(() => {
            this.detecting = null;
        });
        return this.detecting;
    }

    private async detectInternal(): Promise<TinyMistInfo> {
        const modules = this.modules!;
        let firstError = "";
        for (const candidate of this.candidates()) {
            const result = await new Promise<{code: number; text: string; error?: Error}>((resolve) => {
                modules.childProcess.execFile(
                    candidate,
                    ["--version"],
                    {windowsHide: true, timeout: VERSION_TIMEOUT, maxBuffer: 1024 * 1024, encoding: "utf8"},
                    (error, stdout, stderr) => {
                        const rawCode = (error as NodeJS.ErrnoException | null)?.code;
                        resolve({
                            code: typeof rawCode === "number" ? rawCode : error ? 1 : 0,
                            text: `${stdout || ""}\n${stderr || ""}`.trim(),
                            error: error || undefined,
                        });
                    },
                );
            });
            if (result.code === 0) {
                const version = /tinymist\s+v?([0-9][^\s]*)/i.exec(result.text)?.[1] || "";
                this.info = {available: true, path: candidate, version};
                return this.info;
            }
            if (!firstError) {
                firstError = result.error?.message || result.text || `无法执行 ${candidate}`;
            }
        }
        this.info = {
            available: false,
            path: "",
            version: "",
            error: firstError || "未找到 TinyMist。请安装 tinymist，或在设置中填写可执行文件路径。",
        };
        this.emitStatus({stage: "unavailable", detail: this.info.error || "未找到 TinyMist。"});
        return this.info;
    }

    private async ensureStarted(): Promise<void> {
        if (this.ready) {
            return this.ready;
        }
        if (this.starting) {
            return this.starting;
        }
        const starting = this.start();
        this.starting = starting;
        starting.then(
            () => {
                if (this.starting === starting) {
                    this.starting = null;
                }
            },
            () => {
                if (this.starting === starting) {
                    this.starting = null;
                }
            },
        );
        return starting;
    }

    private async start(): Promise<void> {
        const lifecycle = ++this.lifecycle;
        if (this.disposed) {
            throw new Error("TinyMist 管理器已释放。");
        }
        if (!this.enabled) {
            throw new Error("TinyMist 已关闭。");
        }
        const modules = this.modules;
        if (!modules) {
            throw new Error("TinyMist 仅在桌面端可用。");
        }
        const info = await this.detect();
        if (lifecycle !== this.lifecycle) {
            throw new Error("TinyMist 启动已取消。");
        }
        if (!info.available) {
            throw new Error(info.error || "未找到 TinyMist。");
        }

        this.emitStatus({stage: "starting", detail: "正在启动 TinyMist…"});
        const rootDir = modules.fs.mkdtempSync(modules.path.join(modules.os.tmpdir(), "siyuan-typst-lsp-"));
        this.rootDir = rootDir;
        this.rootUri = modules.url.pathToFileURL(rootDir).href;
        this.stderr = "";
        const child = modules.childProcess.spawn(info.path, ["lsp"], {
            cwd: this.rootDir,
            windowsHide: true,
            stdio: ["pipe", "pipe", "pipe"],
        });
        if (lifecycle !== this.lifecycle) {
            child.kill();
            this.cleanupRoot(rootDir);
            throw new Error("TinyMist 启动已取消。");
        }
        this.process = child;
        child.stdout.on("data", (chunk: Uint8Array) => this.handleMessage(chunk));
        child.stderr.on("data", (chunk: Buffer) => {
            this.stderr = `${this.stderr}${chunk.toString("utf8")}`.slice(-4000);
        });
        child.on("error", (error) => {
            if (this.process === child) {
                this.handleProcessFailure(error);
            }
        });
        child.on("exit", (code) => {
            if (this.process === child && !this.disposed) {
                this.handleProcessFailure(new Error(`TinyMist 进程退出（${code}）${this.stderr ? `：${this.stderr}` : ""}`));
            }
        });

        try {
            const result = await this.request<{
            capabilities?: {
                semanticTokensProvider?: {
                    legend?: {tokenTypes?: string[]; tokenModifiers?: string[]};
                };
            };
        }>("initialize", {
            processId: null,
            rootUri: this.rootUri,
            capabilities: {
                general: {positionEncodings: ["utf-16"]},
                workspace: {configuration: false, workspaceFolders: true},
                textDocument: {
                    hover: {contentFormat: ["markdown", "plaintext"]},
                    completion: {
                        completionItem: {
                            snippetSupport: true,
                            documentationFormat: ["markdown", "plaintext"],
                            insertReplaceSupport: true,
                        },
                    },
                    signatureHelp: {
                        signatureInformation: {documentationFormat: ["markdown", "plaintext"]},
                    },
                    semanticTokens: {
                        requests: {full: true, range: false},
                        tokenTypes: TOKEN_TYPES,
                        tokenModifiers: TOKEN_MODIFIERS,
                        formats: ["relative"],
                    },
                    publishDiagnostics: {},
                },
            },
            initializationOptions: {
                semanticTokens: "enable",
                lint: {enabled: true, when: "onType"},
                completion: {triggerSuggest: true, triggerParameterHints: true},
                formatterMode: "disable",
                exportPdf: "never",
                compileStatus: "disable",
                preview: {background: {enabled: false}},
                supportHtmlInMarkdown: false,
                systemFonts: true,
                fontPaths: pluginFontsDir(modules) ? [pluginFontsDir(modules)] : [],
            },
            }, REQUEST_TIMEOUT);
            if (lifecycle !== this.lifecycle) {
                throw new Error("TinyMist 启动已取消。");
            }

            const legend = result.capabilities?.semanticTokensProvider?.legend;
            this.tokenTypes = legend?.tokenTypes?.length ? legend.tokenTypes : TOKEN_TYPES;
            this.tokenModifiers = legend?.tokenModifiers?.length ? legend.tokenModifiers : TOKEN_MODIFIERS;
            this.notify("initialized", {});
            for (const document of this.documents.values()) {
                this.writeDocumentFile(document);
                this.notify("textDocument/didOpen", {
                    textDocument: {
                        uri: document.uri,
                        languageId: "typst",
                        version: document.version,
                        text: document.text,
                    },
                });
            }
            if (lifecycle === this.lifecycle) {
                this.ready = Promise.resolve();
                this.emitStatus({stage: "ready", detail: `TinyMist ${info.version || "已就绪"}`});
            }
        } catch (error) {
            if (this.process === child) {
                this.process = null;
            }
            child.kill();
            this.rejectPending(error instanceof Error ? error : new Error(String(error)));
            this.cleanupRoot(rootDir);
            throw error;
        }
    }

    private handleMessage(chunk: Uint8Array) {
        const messages = this.parser.push(chunk);
        for (const message of messages) {
            if (message.id !== undefined && message.id !== null && (message.result !== undefined || message.error)) {
                const pending = this.pending.get(Number(message.id));
                if (!pending) {
                    continue;
                }
                clearTimeout(pending.timer);
                this.pending.delete(Number(message.id));
                if (message.error) {
                    pending.reject(new Error(message.error.message));
                } else {
                    pending.resolve(message.result);
                }
                continue;
            }
            if (!message.method) {
                continue;
            }
            this.handleServerMessage(message);
        }
    }

    private handleServerMessage(message: LspMessage) {
        const params = message.params as {uri?: string; diagnostics?: LspDiagnostic[]; items?: unknown[]} | undefined;
        if (message.method === "textDocument/publishDiagnostics" && params?.uri) {
            const document = Array.from(this.documents.values()).find((item) => item.uri === params.uri);
            if (document) {
                this.diagnosticListeners.get(document.blockId)?.forEach((listener) => listener(params.diagnostics || []));
            }
            return;
        }
        if (message.id === undefined || message.id === null) {
            return;
        }
        let result: unknown = null;
        if (message.method === "workspace/configuration") {
            result = (params?.items || []).map(() => null);
        } else if (message.method === "workspace/workspaceFolders") {
            result = [{uri: this.rootUri, name: "Typst"}];
        }
        this.send({jsonrpc: "2.0", id: message.id, result});
    }

    private send(message: LspMessage) {
        if (!this.process?.stdin?.writable) {
            throw new Error("TinyMist 进程未运行。");
        }
        this.process.stdin.write(encodeLspMessage(message));
    }

    private notify(method: string, params: unknown) {
        this.send({jsonrpc: "2.0", method, params});
    }

    private request<T>(method: string, params: unknown, timeout = REQUEST_TIMEOUT): Promise<T> {
        if (!this.process?.stdin?.writable) {
            return Promise.reject(new Error("TinyMist 进程未运行。"));
        }
        const id = ++this.sequence;
        return new Promise<T>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`TinyMist 请求超时：${method}`));
            }, timeout);
            this.pending.set(id, {
                resolve: resolve as (value: unknown) => void,
                reject,
                timer,
            });
            try {
                this.send({jsonrpc: "2.0", id, method, params});
            } catch (error) {
                clearTimeout(timer);
                this.pending.delete(id);
                reject(error instanceof Error ? error : new Error(String(error)));
            }
        });
    }

    private documentDir(blockId: string): string {
        return this.modules!.path.join(this.rootDir, blockId.replace(/[^a-zA-Z0-9_-]/g, "_"));
    }

    private documentFile(document: TinyMistDocument): string {
        return this.modules!.path.join(this.documentDir(document.blockId), "main.typ");
    }

    private bibliographyFile(document: TinyMistDocument): string {
        return this.modules!.path.join(this.documentDir(document.blockId), "references.bib");
    }

    private writeDocumentFile(document: TinyMistDocument) {
        if (!this.modules || !this.rootDir) {
            return;
        }
        this.modules.fs.mkdirSync(this.documentDir(document.blockId), {recursive: true});
        this.modules.fs.writeFileSync(this.documentFile(document), document.text, "utf8");
        if (document.bibliography !== undefined) {
            this.modules.fs.writeFileSync(this.bibliographyFile(document), document.bibliography, "utf8");
        }
    }

    async openDocument(blockId: string, text: string, bibliography?: string): Promise<TinyMistDocument> {
        await this.ensureStarted();
        const existing = this.documents.get(blockId);
        if (existing) {
            existing.refs += 1;
            return existing;
        }
        const file = this.modules!.path.join(this.documentDir(blockId), "main.typ");
        const document: TinyMistDocument = {
            blockId,
            uri: this.modules!.url.pathToFileURL(file).href,
            version: 1,
            text,
            bibliography,
            refs: 1,
        };
        this.documents.set(blockId, document);
        this.writeDocumentFile(document);
        this.notify("textDocument/didOpen", {
            textDocument: {uri: document.uri, languageId: "typst", version: document.version, text},
        });
        return document;
    }

    async changeDocument(blockId: string, text: string): Promise<void> {
        if (!this.enabled) {
            return;
        }
        await this.ensureStarted();
        const document = this.documents.get(blockId);
        if (!document) {
            await this.openDocument(blockId, text);
            return;
        }
        document.text = text;
        document.version += 1;
        this.notify("textDocument/didChange", {
            textDocument: {uri: document.uri, version: document.version},
            contentChanges: [{text}],
        });
    }

    async setDocumentBibliography(blockId: string, bibliography: string): Promise<void> {
        const document = this.documents.get(blockId);
        if (!document) {
            return;
        }
        document.bibliography = bibliography;
        this.writeDocumentFile(document);
        if (this.process?.stdin?.writable) {
            const uri = this.modules!.url.pathToFileURL(this.bibliographyFile(document)).href;
            this.notify("workspace/didChangeWatchedFiles", {
                changes: [{uri, type: 2}],
            });
        }
    }

    async saveDocument(blockId: string): Promise<void> {
        if (!this.enabled) {
            return;
        }
        await this.ensureStarted();
        const document = this.documents.get(blockId);
        if (!document) {
            return;
        }
        this.writeDocumentFile(document);
        this.notify("textDocument/didSave", {textDocument: {uri: document.uri}, text: document.text});
    }

    async closeDocument(blockId: string): Promise<void> {
        const document = this.documents.get(blockId);
        if (!document) {
            return;
        }
        document.refs = Math.max(0, document.refs - 1);
        if (document.refs > 0) {
            return;
        }
        if (this.process?.stdin?.writable) {
            this.notify("textDocument/didClose", {textDocument: {uri: document.uri}});
        }
        this.documents.delete(blockId);
        if (this.modules && this.rootDir) {
            try {
                this.modules.fs.rmSync(this.documentDir(blockId), {recursive: true, force: true});
            } catch {
                // The process may already have exited.
            }
        }
    }

    async completion(blockId: string, position: LspPosition): Promise<LspCompletionItem[]> {
        const document = this.documents.get(blockId);
        if (!document) {
            return [];
        }
        const result = await this.request<{items?: LspCompletionItem[]} | LspCompletionItem[]>("textDocument/completion", {
            textDocument: {uri: document.uri},
            position,
        });
        return Array.isArray(result) ? result : result.items || [];
    }

    async hover(blockId: string, position: LspPosition): Promise<LspHover | null> {
        const document = this.documents.get(blockId);
        if (!document) {
            return null;
        }
        return this.request<LspHover | null>("textDocument/hover", {
            textDocument: {uri: document.uri},
            position,
        });
    }

    async signatureHelp(blockId: string, position: LspPosition): Promise<LspSignatureHelp | null> {
        const document = this.documents.get(blockId);
        if (!document) {
            return null;
        }
        return this.request<LspSignatureHelp | null>("textDocument/signatureHelp", {
            textDocument: {uri: document.uri},
            position,
            context: {triggerKind: 1, isRetrigger: false},
        });
    }

    async semanticTokens(blockId: string): Promise<SemanticToken[]> {
        const document = this.documents.get(blockId);
        if (!document) {
            return [];
        }
        const result = await this.request<LspSemanticTokens>("textDocument/semanticTokens/full", {
            textDocument: {uri: document.uri},
        });
        return decodeSemanticTokens(result.data || [], this.tokenTypes, this.tokenModifiers);
    }

    private cleanupRoot(rootDir = this.rootDir) {
        if (this.modules && rootDir) {
            try {
                this.modules.fs.rmSync(rootDir, {recursive: true, force: true});
            } catch {
                // A locked temporary file is harmless.
            }
        }
        if (this.rootDir === rootDir) {
            this.rootDir = "";
            this.rootUri = "";
        }
    }

    private handleProcessFailure(error: Error) {
        this.lifecycle += 1;
        this.rejectPending(error);
        const child = this.process;
        const rootDir = this.rootDir;
        this.process = null;
        child?.kill();
        this.ready = null;
        this.starting = null;
        this.cleanupRoot(rootDir);
        this.emitStatus({stage: "error", detail: error.message});
    }

    private rejectPending(error: Error) {
        this.pending.forEach((pending) => {
            clearTimeout(pending.timer);
            pending.reject(error);
        });
        this.pending.clear();
    }

    async stop() {
        this.lifecycle += 1;
        const child = this.process;
        const rootDir = this.rootDir;
        this.ready = null;
        this.starting = null;
        if (child?.stdin?.writable) {
            try {
                await this.request("shutdown", null, 2_000);
                this.notify("exit", null);
            } catch {
                // The process may already be unavailable.
            }
        }
        if (this.process === child) {
            this.process = null;
        }
        this.rejectPending(new Error("TinyMist 进程已停止。"));
        child?.kill();
        this.cleanupRoot(rootDir);
    }

    dispose() {
        this.disposed = true;
        void this.stop();
        this.documents.clear();
        this.diagnosticListeners.clear();
        this.statusListeners.clear();
    }
}

export const tinymistManager = new TinyMistManager();
