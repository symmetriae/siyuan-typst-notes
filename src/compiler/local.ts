import {
    PLUGIN_NAME,
    type LocalTypstInfo,
    type TypstCompileResult,
    type TypstDiagnostic,
    type TypstPdfResult,
} from "../constants";
import {hashString} from "../util";

type ChildProcessModule = typeof import("node:child_process");
type FsModule = typeof import("node:fs");
type OsModule = typeof import("node:os");
type PathModule = typeof import("node:path");
type UrlModule = typeof import("node:url");

export interface NodeModules {
    childProcess: ChildProcessModule;
    fs: FsModule;
    os: OsModule;
    path: PathModule;
    url: UrlModule;
}

interface LocalCompilerOptions {
    executable?: string;
    fontsDir?: string;
}

interface ProcessResult {
    code: number;
    stdout: string;
    stderr: string;
    killed: boolean;
    spawnError: boolean;
    error?: Error;
}

const CACHE_LIMIT = 24;
const VERSION_TIMEOUT = 5_000;
const COMPILE_TIMEOUT = 120_000;

/**
 * Access the Node.js modules exposed by SiYuan's desktop renderer. SiYuan enables
 * nodeIntegration for local windows, but the browser frontend has no `require`;
 * returning null there keeps the WebAssembly fallback intact.
 */
export function getNodeModules(): NodeModules | null {
    const request = (window as unknown as {require?: (id: string) => unknown}).require;
    if (typeof request !== "function") {
        return null;
    }
    try {
        const childProcess = request("child_process") as ChildProcessModule;
        const fs = request("fs") as FsModule;
        const os = request("os") as OsModule;
        const path = request("path") as PathModule;
        const url = request("url") as UrlModule;
        if (typeof childProcess?.execFile !== "function" || typeof fs?.mkdtempSync !== "function" || typeof url?.pathToFileURL !== "function") {
            return null;
        }
        return {childProcess, fs, os, path, url};
    } catch {
        return null;
    }
}

export function pluginFontsDir(modules: NodeModules): string {
    try {
        const workspace = (window.siyuan as unknown as {config?: {system?: {workspaceDir?: string}}})
            ?.config?.system?.workspaceDir;
        if (!workspace) {
            return "";
        }
        const dir = modules.path.join(workspace, "data", "plugins", PLUGIN_NAME, "fonts");
        return modules.fs.existsSync(dir) ? dir : "";
    } catch {
        return "";
    }
}

function isAbsolutePath(value: string, path: PathModule): boolean {
    return path.isAbsolute(value) || /^[A-Za-z]:[\\/]/.test(value);
}

function parseDiagnostics(output: string): TypstDiagnostic[] {
    const diagnostics: TypstDiagnostic[] = [];
    const lines = output.replace(/\r\n?/g, "\n").split("\n");
    const pattern = /^(.*?):(\d+):(\d+):\s*(error|warning):\s*(.*)$/;
    for (let index = 0; index < lines.length; index++) {
        const match = pattern.exec(lines[index].trim());
        if (!match) {
            continue;
        }
        let message = match[5].trim();
        if (!message) {
            const next = lines[index + 1]?.trim() || "";
            if (next && !pattern.test(next)) {
                message = next;
                index += 1;
            }
        }
        let file = match[1].replace(/^\\\\\?\\/, "").replaceAll("\\", "/");
        if (file.endsWith("/main.typ")) {
            file = "main.typ";
        }
        diagnostics.push({
            severity: match[4] === "warning" ? "warning" : "error",
            message,
            path: file,
            line: Number(match[2]) || undefined,
            column: Number(match[3]) || undefined,
            hints: [],
        });
    }
    // Short diagnostics put hints on following lines starting with "hint:" or "= help:".
    if (diagnostics.length) {
        let current = diagnostics[diagnostics.length - 1];
        for (const line of lines) {
            const hint = /^\s*(?:hint|= help):\s*(.+)$/.exec(line);
            if (hint) {
                current.hints.push(hint[1].trim());
            }
        }
    }
    return diagnostics;
}

export class LocalTypstCompiler {
    private readonly modules: NodeModules;
    private executable: string;
    private readonly fontsDir: string;
    private info: LocalTypstInfo | null = null;
    private cache = new Map<string, TypstCompileResult>();
    private queue: Promise<unknown> = Promise.resolve();
    private active = new Set<{kill: () => void}>();
    private disposed = false;

    constructor(modules: NodeModules, options: LocalCompilerOptions = {}) {
        this.modules = modules;
        this.executable = options.executable?.trim() || "";
        this.fontsDir = options.fontsDir || "";
    }

    getInfo(): LocalTypstInfo | null {
        return this.info;
    }

    private exec(exe: string, args: string[], timeout: number): Promise<ProcessResult> {
        return new Promise((resolve) => {
            let child: {kill: () => void};
            try {
                child = this.modules.childProcess.execFile(
                    exe,
                    args,
                    {
                        windowsHide: true,
                        timeout,
                        maxBuffer: 16 * 1024 * 1024,
                        encoding: "utf8",
                    },
                    (error, stdout, stderr) => {
                        this.active.delete(child);
                        const rawCode = (error as NodeJS.ErrnoException | null)?.code;
                        const code = typeof rawCode === "number" ? rawCode : (error ? 1 : 0);
                        resolve({
                            code,
                            stdout: String(stdout || ""),
                            stderr: String(stderr || ""),
                            killed: Boolean((error as (NodeJS.ErrnoException & {killed?: boolean}) | null)?.killed),
                            spawnError: typeof rawCode === "string",
                            error: error || undefined,
                        });
                    },
                );
                this.active.add(child);
            } catch (error) {
                resolve({
                    code: 1,
                    stdout: "",
                    stderr: "",
                    killed: false,
                    spawnError: true,
                    error: error instanceof Error ? error : new Error(String(error)),
                });
            }
        });
    }

    private candidates(): string[] {
        const {fs, os, path} = this.modules;
        const home = (() => {
            try {
                return os.homedir();
            } catch {
                return "";
            }
        })();
        const env = (() => {
            try {
                return (globalThis as unknown as {process?: {env?: Record<string, string | undefined>}}).process?.env || {};
            } catch {
                return {};
            }
        })();
        const values = [
            this.executable,
            "typst",
            env.TYPST_PATH || "",
            env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links", "typst.exe") : "",
            home ? path.join(home, ".cargo", "bin", "typst.exe") : "",
            home ? path.join(home, ".cargo", "bin", "typst") : "",
            env.ProgramFiles ? path.join(env.ProgramFiles, "Typst", "typst.exe") : "",
            env.ProgramData ? path.join(env.ProgramData, "chocolatey", "bin", "typst.exe") : "",
            home ? path.join(home, "scoop", "shims", "typst.exe") : "",
            "/usr/local/bin/typst",
            "/opt/homebrew/bin/typst",
            "/usr/bin/typst",
        ].filter(Boolean);
        const seen = new Set<string>();
        return values.filter((value) => {
            if (seen.has(value)) {
                return false;
            }
            seen.add(value);
            if (value === "typst" || isAbsolutePath(value, path)) {
                return value === "typst" || fs.existsSync(value);
            }
            return true;
        });
    }

    async detect(force = false): Promise<LocalTypstInfo> {
        if (this.info && !force) {
            return this.info;
        }
        let firstError = "";
        for (const candidate of this.candidates()) {
            const result = await this.exec(candidate, ["--version"], VERSION_TIMEOUT);
            const text = `${result.stdout}\n${result.stderr}`.trim();
            if (result.code === 0) {
                const version = /typst\s+([0-9][^\s]*)/i.exec(text)?.[1] || "";
                this.info = {available: true, path: candidate, version};
                return this.info;
            }
            if (!firstError) {
                firstError = result.error?.message || text || `无法执行 ${candidate}`;
            }
        }
        this.info = {
            available: false,
            path: "",
            version: "",
            error: firstError || "未找到本地 Typst。请运行 `winget install --id Typst.Typst`，或在设置中填写 typst 可执行文件路径。",
        };
        return this.info;
    }

    private enqueue<T>(task: () => Promise<T>): Promise<T> {
        const next = this.queue.then(task, task);
        this.queue = next.then(() => undefined, () => undefined);
        return next;
    }

    private async compileFile(
        source: string,
        format: "svg" | "pdf",
        projectDir?: string,
        keepPdf = false,
        bibliography?: string,
    ): Promise<TypstCompileResult | TypstPdfResult> {
        if (this.disposed) {
            throw new Error("本地 Typst 编译器已释放。");
        }
        const info = await this.detect();
        if (!info.available) {
            throw new Error(info.error || "本地 Typst 不可用。");
        }
        const started = performance.now();
        const {fs, os, path} = this.modules;
        const persistent = Boolean(projectDir);
        const dir = persistent ? projectDir! : fs.mkdtempSync(path.join(os.tmpdir(), "siyuan-typst-"));
        const outputDir = persistent ? fs.mkdtempSync(path.join(os.tmpdir(), "siyuan-typst-out-")) : dir;
        const mainFile = path.join(dir, "main.typ");
        try {
            if (persistent) {
                fs.mkdirSync(dir, {recursive: true});
            }
            fs.writeFileSync(mainFile, source.replace(/\r\n?/g, "\n"), "utf8");
            if (bibliography !== undefined) {
                fs.writeFileSync(path.join(dir, "references.bib"), bibliography.replace(/\r\n?/g, "\n"), "utf8");
            }
            const args = ["compile", "--diagnostic-format", "short", "--root", dir];
            if (this.fontsDir && fs.existsSync(this.fontsDir)) {
                args.push("--font-path", this.fontsDir);
            }
            let outputFile = "";
            if (format === "pdf") {
                outputFile = path.join(outputDir, "out.pdf");
                args.push("--format", "pdf", mainFile, outputFile);
            } else {
                outputFile = path.join(outputDir, "page-{p}.svg");
                args.push("--format", "svg", mainFile, outputFile);
            }
            const result = await this.exec(info.path, args, COMPILE_TIMEOUT);
            if (result.spawnError) {
                throw new Error(`无法启动本地 Typst：${result.error?.message || info.path}`);
            }
            if (result.killed) {
                throw new Error("本地 Typst 编译超时。");
            }
            const diagnostics = parseDiagnostics(`${result.stderr}\n${result.stdout}`);
            const duration = performance.now() - started;
            if (result.code !== 0 && diagnostics.length === 0) {
                diagnostics.push({
                    severity: "error",
                    message: result.stderr.trim() || result.error?.message || `本地 Typst 编译失败（退出码 ${result.code}）。`,
                    hints: [],
                });
            }
            if (format === "pdf") {
                let pdf: Uint8Array | undefined;
                if (result.code === 0 && fs.existsSync(outputFile)) {
                    pdf = new Uint8Array(fs.readFileSync(outputFile));
                    if (persistent && keepPdf && pdf.byteLength) {
                        try {
                            fs.writeFileSync(path.join(dir, "main.pdf"), pdf);
                        } catch {
                            // The project folder might be read-only; the downloaded PDF still works.
                        }
                    }
                }
                if (result.code === 0 && !pdf?.byteLength && diagnostics.length === 0) {
                    diagnostics.push({severity: "error", message: "本地 Typst 没有生成 PDF 文件。", hints: []});
                }
                return {
                    ok: Boolean(pdf?.byteLength) && result.code === 0,
                    pdf,
                    diagnostics,
                    duration,
                    backend: "local",
                    typstVersion: info.version,
                };
            }
            let svg: string[] | undefined;
            if (result.code === 0) {
                const files = fs.readdirSync(outputDir)
                    .map((name: string) => ({name, match: /^page-(\d+)\.svg$/.exec(name)}))
                    .filter((item: {name: string; match: RegExpExecArray | null}) => item.match)
                    .sort((a: {match: RegExpExecArray | null}, b: {match: RegExpExecArray | null}) =>
                        Number(a.match![1]) - Number(b.match![1]));
                if (files.length) {
                    svg = files.map((item: {name: string}) => fs.readFileSync(path.join(outputDir, item.name), "utf8"));
                }
            }
            if (result.code === 0 && !svg?.length && diagnostics.length === 0) {
                diagnostics.push({severity: "error", message: "本地 Typst 没有生成 SVG 页面。", hints: []});
            }
            return {
                ok: Boolean(svg?.length) && result.code === 0,
                svg,
                diagnostics,
                duration,
                cached: false,
                backend: "local",
                typstVersion: info.version,
            };
        } finally {
            try {
                fs.rmSync(outputDir, {recursive: true, force: true});
            } catch {
                // A locked temporary file is harmless and will be cleaned by the OS.
            }
        }
    }

    /** Mirror the block source into a persistent project's main.typ. */
    syncProject(source: string, projectDir: string, bibliography?: string): void {
        const {fs, path} = this.modules;
        fs.mkdirSync(projectDir, {recursive: true});
        fs.writeFileSync(path.join(projectDir, "main.typ"), source.replace(/\r\n?/g, "\n"), "utf8");
        if (bibliography !== undefined) {
            fs.writeFileSync(path.join(projectDir, "references.bib"), bibliography.replace(/\r\n?/g, "\n"), "utf8");
        }
    }

    async compileSvg(source: string, projectDir?: string, bibliography?: string): Promise<TypstCompileResult> {
        const key = `${projectDir || ""}\u0000${hashString(source)}\u0000${hashString(bibliography || "")}`;
        const cached = this.cache.get(key);
        if (cached) {
            return {...cached, cached: true};
        }
        const result = await this.enqueue(async () =>
            this.compileFile(source, "svg", projectDir, false, bibliography) as Promise<TypstCompileResult>);
        if (result.ok) {
            this.cache.set(key, result);
            while (this.cache.size > CACHE_LIMIT) {
                const oldest = this.cache.keys().next().value;
                if (oldest === undefined) {
                    break;
                }
                this.cache.delete(oldest);
            }
        }
        return result;
    }

    async compilePdf(source: string, projectDir?: string, keepPdf = false, bibliography?: string): Promise<TypstPdfResult> {
        return this.enqueue(async () =>
            this.compileFile(source, "pdf", projectDir, keepPdf, bibliography) as Promise<TypstPdfResult>);
    }

    clearCache() {
        this.cache.clear();
    }

    dispose() {
        this.disposed = true;
        this.cache.clear();
        this.active.forEach((child) => {
            try {
                child.kill();
            } catch {
                // The process may already have exited.
            }
        });
        this.active.clear();
    }
}
