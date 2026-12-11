import {CUSTOM_BLOCK_INFO} from "../constants";

const INFO_LINE = `;;;${CUSTOM_BLOCK_INFO}`;

export function isTypstCustomBlockMarkdown(markdown: string): boolean {
    const firstLine = (markdown || "").split(/\r?\n/, 1)[0];
    return firstLine === INFO_LINE;
}

export function buildCustomBlockMarkdown(source: string): string {
    const normalized = source.replace(/\r\n?/g, "\n").replace(/\n+$/g, "");
    return `${INFO_LINE}\n${normalized}\n;;;`;
}

export function parseCustomBlockKramdown(kramdown: string): string | null {
    const normalized = (kramdown || "").replace(/\r\n?/g, "\n");
    const lines = normalized.split("\n");
    if (lines.length < 2 || !lines[0].startsWith(";;;")) {
        return null;
    }
    // kramdown returned by the kernel ends with the block's IAL line, e.g.
    // {: id="..." updated="..."}, so the closing ;;; is not necessarily last.
    let end = -1;
    for (let index = 1; index < lines.length; index++) {
        if (lines[index].trim() === ";;;") {
            end = index;
            break;
        }
    }
    if (end < 0) {
        return null;
    }
    return lines.slice(1, end).join("\n");
}

/**
 * A custom block cannot contain a line that is exactly ";;;", because that line
 * terminates the block in SiYuan's parser. Return an error message when the source
 * would be unrepresentable, otherwise null.
 */
export function validateSource(source: string): string | null {
    const lines = source.replace(/\r\n?/g, "\n").split("\n");
    for (let index = 0; index < lines.length; index++) {
        if (lines[index].trim() === ";;;") {
            return `第 ${index + 1} 行是单独的 ;;;，会截断思源的自定义块。请改写这一行。`;
        }
    }
    return null;
}

export function normalizeDirectoryPath(path: string): string {
    const normalized = (path || "/").replace(/\\/g, "/").replace(/\/+/g, "/");
    if (normalized === "/") {
        return "/";
    }
    return normalized.replace(/\/+$/, "") || "/";
}

export function directoryPathFromDocPath(path: string): string {
    const normalized = (path || "/").replace(/\\/g, "/");
    return normalizeDirectoryPath(normalized.replace(/\/[^/]+\.sy$/, ""));
}

export function directoryPathFromEntryPath(path: string): string {
    const normalized = (path || "/").replace(/\\/g, "/");
    return normalizeDirectoryPath(normalized.replace(/\.sy$/, ""));
}

export function parentIdFromDirectoryPath(path: string): string | null {
    const normalized = normalizeDirectoryPath(path);
    return normalized === "/" ? null : normalized.split("/").pop() || null;
}

export function docPathForTitle(title: string, directory = "/"): string {
    const safe = title.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim() || "未命名 Typst 文档";
    const dir = normalizeDirectoryPath(directory);
    return dir === "/" ? `/${safe}` : `${dir}/${safe}`;
}
