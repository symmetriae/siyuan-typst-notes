import {
    PLUGIN_NAME,
    type LocalTypstInfo,
    type TypstCompileResult,
    type TypstConfig,
    type TypstEngine,
    type TypstPdfResult,
    type TypstProjectContext,
} from "../constants";
import {getNodeModules, LocalTypstCompiler, type NodeModules, pluginFontsDir} from "./local";
import {wasmCompiler, type CompilerStatusListener} from "./wasm";
import {resolveBlockReferences} from "../siyuan/references";

type ResolvedBackend =
    | {backend: "local"; compiler: LocalTypstCompiler; info: LocalTypstInfo}
    | {backend: "wasm"};

/**
 * Chooses between the local Typst CLI (desktop, full feature set) and the bundled
 * WebAssembly compiler (browser, or no local typst). The public surface is kept
 * identical so blocks and the studio do not need to know which engine ran.
 */
export class TypstCompilerManager {
    private local: LocalTypstCompiler | null = null;
    private localInfo: LocalTypstInfo | null = null;
    private detecting: Promise<LocalTypstInfo> | null = null;
    private config: Pick<TypstConfig, "engine" | "typstPath" | "projectRoot" | "keepProjectPdf"> = {
        engine: "auto",
        typstPath: "",
        projectRoot: "",
        keepProjectPdf: true,
    };
    private projectOverrides = new Map<string, string>();
    private statusListeners = new Set<CompilerStatusListener>();

    constructor() {
        wasmCompiler.onStatus((status) => this.emitStatus(status.detail));
    }

    configure(config: Pick<TypstConfig, "engine" | "typstPath" | "projectRoot" | "keepProjectPdf">) {
        const pathChanged = config.typstPath !== this.config.typstPath;
        this.config = {
            engine: config.engine,
            typstPath: config.typstPath,
            projectRoot: config.projectRoot,
            keepProjectPdf: config.keepProjectPdf,
        };
        if (pathChanged) {
            this.local?.dispose();
            this.local = null;
            this.localInfo = null;
            this.detecting = null;
        }
    }

    onStatus(listener: CompilerStatusListener): () => void {
        this.statusListeners.add(listener);
        return () => this.statusListeners.delete(listener);
    }

    private emitStatus(detail: string) {
        this.statusListeners.forEach((listener) => listener({stage: "loading", detail}));
    }

    getLocalInfo(): LocalTypstInfo | null {
        return this.localInfo;
    }

    get engine(): TypstEngine {
        return this.config.engine;
    }

    private ensureLocal(): LocalTypstCompiler | null {
        const modules = getNodeModules();
        if (!modules) {
            return null;
        }
        if (!this.local) {
            this.local = new LocalTypstCompiler(modules, {
                executable: this.config.typstPath,
                fontsDir: pluginFontsDir(modules),
            });
        }
        return this.local;
    }

    private workspaceDir(): string {
        return (window.siyuan as unknown as {config?: {system?: {workspaceDir?: string}}})
            ?.config?.system?.workspaceDir || "";
    }

    defaultProjectRoot(): string {
        const modules = getNodeModules();
        if (!modules) {
            return "";
        }
        const workspace = this.workspaceDir();
        return workspace
            ? modules.path.join(workspace, "data", "storage", "petal", PLUGIN_NAME, "projects")
            : "";
    }

    private normalizeProjectPath(value: string, modules: NodeModules): string {
        let normalized = value.trim();
        if (normalized === "~" || normalized.startsWith("~/") || normalized.startsWith("~\\")) {
            normalized = modules.path.join(modules.os.homedir(), normalized.slice(1));
        }
        if (!modules.path.isAbsolute(normalized)) {
            const workspace = this.workspaceDir();
            normalized = modules.path.join(workspace || modules.os.homedir(), normalized);
        }
        return modules.path.normalize(normalized);
    }

    private projectRootPath(): string {
        const configured = this.config.projectRoot?.trim();
        if (!configured) {
            return "";
        }
        const modules = getNodeModules();
        if (!modules) {
            return "";
        }
        return this.normalizeProjectPath(configured, modules);
    }

    projectRootConfigured(): boolean {
        return Boolean(this.config.projectRoot?.trim());
    }

    /** Remember a per-block project folder chosen in the studio. */
    setProjectDir(blockId: string, dir: string | null) {
        if (!blockId) {
            return;
        }
        if (dir) {
            this.projectOverrides.set(blockId, dir);
        } else {
            this.projectOverrides.delete(blockId);
        }
    }

    /** Absolute directory for a block's persistent project, or undefined when disabled. */
    projectDir(context?: TypstProjectContext): string | undefined {
        if (!context?.blockId) {
            return undefined;
        }
        const modules = getNodeModules();
        if (!modules) {
            return undefined;
        }
        if (context.projectDir) {
            return this.normalizeProjectPath(context.projectDir, modules);
        }
        const overridden = this.projectOverrides.get(context.blockId);
        if (overridden) {
            return this.normalizeProjectPath(overridden, modules);
        }
        const root = this.projectRootPath();
        if (!root) {
            return undefined;
        }
        const title = (context.title || "Typst")
            .replace(/[\\/:*?"<>|]/g, " ")
            .replace(/\s+/g, " ")
            .replace(/[. ]+$/g, "")
            .trim()
            .slice(0, 40) || "Typst";
        const idPart = context.blockId.includes("-")
            ? context.blockId.split("-").pop() || context.blockId
            : context.blockId;
        return modules.path.join(root, `${title}-${idPart.slice(-8)}`);
    }

    syncProjectSource(source: string, context?: TypstProjectContext): void {
        const dir = this.projectDir(context);
        if (!dir) {
            return;
        }
        const local = this.ensureLocal();
        if (!local) {
            return;
        }
        try {
            local.syncProject(source, dir, context?.bibliography);
        } catch {
            // Project mirroring is best-effort; compilation will report a useful error.
        }
    }

    async pickFolder(): Promise<string> {
        const modules = getNodeModules();
        if (!modules) {
            throw new Error("仅桌面版支持选择文件夹。");
        }
        const platform = (globalThis as unknown as {process?: {platform?: string}}).process?.platform || "";
        const run = (command: string, args: string[]): Promise<string> => new Promise((resolve) => {
            try {
                modules.childProcess.execFile(
                    command,
                    args,
                    {windowsHide: true, timeout: 300_000, maxBuffer: 1024 * 1024, encoding: "utf8"},
                    (_error, stdout) => resolve(String(stdout || "").trim()),
                );
            } catch {
                resolve("");
            }
        });
        if (platform === "win32") {
            const script = [
                "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
                "Add-Type -AssemblyName System.Windows.Forms",
                "$dialog = New-Object System.Windows.Forms.FolderBrowserDialog",
                "$dialog.Description = '选择 Typst 项目文件夹'",
                "$dialog.ShowNewFolderButton = $true",
                "if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dialog.SelectedPath) }",
            ].join("; ");
            return run("powershell.exe", ["-NoProfile", "-STA", "-Command", script]);
        }
        if (platform === "darwin") {
            return run("osascript", ["-e", "POSIX path of (choose folder with prompt \"选择 Typst 项目文件夹\")"]);
        }
        const zenity = await run("zenity", ["--file-selection", "--directory", "--title=选择 Typst 项目文件夹"]);
        if (zenity) {
            return zenity;
        }
        return run("kdialog", ["--getexistingdirectory", ".", "--title", "选择 Typst 项目文件夹"]);
    }

    async openPath(target: string): Promise<void> {
        const modules = getNodeModules();
        if (!modules || !target) {
            throw new Error("仅桌面版支持打开文件夹。");
        }
        const {childProcess, fs} = modules;
        try {
            fs.mkdirSync(target, {recursive: true});
        } catch {
            // Explorer/open will still report a useful error if the path is invalid.
        }
        const platform = (globalThis as unknown as {process?: {platform?: string}}).process?.platform || "";
        const command = platform === "win32" ? "explorer.exe" : platform === "darwin" ? "open" : "xdg-open";
        await new Promise<void>((resolve, reject) => {
            try {
                childProcess.execFile(command, [target], {windowsHide: true}, () => resolve());
            } catch (error) {
                reject(error instanceof Error ? error : new Error(String(error)));
            }
        });
    }

    async detectLocal(force = false): Promise<LocalTypstInfo> {
        if (this.localInfo && !force) {
            return this.localInfo;
        }
        if (this.detecting) {
            return this.detecting;
        }
        const local = this.ensureLocal();
        if (!local) {
            this.localInfo = {
                available: false,
                path: "",
                version: "",
                error: "本地 Typst 仅支持桌面版；浏览器中会自动使用内置 WebAssembly 引擎。",
            };
            return this.localInfo;
        }
        this.detecting = local.detect(force)
            .then((info) => {
                this.localInfo = info;
                this.emitStatus(info.available
                    ? `本地 Typst ${info.version} 已就绪`
                    : "未找到本地 Typst，将使用内置引擎");
                return info;
            })
            .finally(() => {
                this.detecting = null;
            });
        return this.detecting;
    }

    async engineSummary(): Promise<string> {
        if (this.config.engine === "wasm") {
            return "内置 WebAssembly（手动选择）";
        }
        const info = await this.detectLocal();
        if (this.config.engine === "local") {
            return info.available ? `本地 Typst ${info.version}` : "本地 Typst 不可用";
        }
        return info.available ? `本地 Typst ${info.version}` : "内置 WebAssembly（未找到本地 Typst）";
    }

    private async resolveBackend(): Promise<ResolvedBackend> {
        if (this.config.engine === "wasm") {
            return {backend: "wasm"};
        }
        const info = await this.detectLocal();
        if (!info.available) {
            if (this.config.engine === "local") {
                throw new Error(info.error || "本地 Typst 不可用，请检查安装路径。");
            }
            return {backend: "wasm"};
        }
        const compiler = this.ensureLocal();
        if (!compiler) {
            if (this.config.engine === "local") {
                throw new Error("本地 Typst 仅支持桌面版。");
            }
            return {backend: "wasm"};
        }
        return {backend: "local", compiler, info};
    }

    async compileSvg(source: string, context?: TypstProjectContext): Promise<TypstCompileResult> {
        const prepared = await resolveBlockReferences(source);
        const withDiagnostics = (result: TypstCompileResult): TypstCompileResult => ({
            ...result,
            diagnostics: [...prepared.diagnostics, ...result.diagnostics],
        });
        const target = await this.resolveBackend();
        if (target.backend === "local") {
            try {
                return withDiagnostics(await target.compiler.compileSvg(
                    prepared.source,
                    this.projectDir(context),
                    context?.bibliography,
                ));
            } catch (error) {
                if (this.config.engine !== "auto") {
                    throw error;
                }
                this.markLocalFailed(error);
                return withDiagnostics(await wasmCompiler.compileSvg(prepared.source, context?.bibliography));
            }
        }
        return withDiagnostics(await wasmCompiler.compileSvg(prepared.source, context?.bibliography));
    }

    async compilePdf(source: string, context?: TypstProjectContext): Promise<TypstPdfResult> {
        const prepared = await resolveBlockReferences(source);
        const withDiagnostics = (result: TypstPdfResult): TypstPdfResult => ({
            ...result,
            diagnostics: [...prepared.diagnostics, ...result.diagnostics],
        });
        const target = await this.resolveBackend();
        if (target.backend === "local") {
            try {
                return withDiagnostics(await target.compiler.compilePdf(
                    prepared.source,
                    this.projectDir(context),
                    this.config.keepProjectPdf,
                    context?.bibliography,
                ));
            } catch (error) {
                if (this.config.engine !== "auto") {
                    throw error;
                }
                this.markLocalFailed(error);
                return withDiagnostics(await wasmCompiler.compilePdf(prepared.source, context?.bibliography));
            }
        }
        return withDiagnostics(await wasmCompiler.compilePdf(prepared.source, context?.bibliography));
    }

    private markLocalFailed(error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        if (this.localInfo) {
            this.localInfo = {...this.localInfo, available: false, error: message};
        }
        this.emitStatus(`本地 Typst 调用失败，已回退到内置引擎：${message}`);
    }

    clearCache() {
        this.local?.clearCache();
        wasmCompiler.clearCache();
    }

    dispose() {
        this.local?.dispose();
        this.local = null;
        this.localInfo = null;
        this.detecting = null;
        wasmCompiler.dispose();
        this.statusListeners.clear();
    }
}

export const typstCompiler = new TypstCompilerManager();
