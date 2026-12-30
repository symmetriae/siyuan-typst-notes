import {isTypstCustomBlockMarkdown} from "./markdown";

export interface KernelResponse<T> {
    code: number;
    msg: string;
    data: T;
}

function apiToken(): string {
    try {
        return window.siyuan?.config?.api?.token || "";
    } catch {
        return "";
    }
}

async function post<T>(path: string, body: Record<string, unknown> = {}): Promise<T> {
    const headers: Record<string, string> = {"Content-Type": "application/json"};
    const token = apiToken();
    if (token) {
        headers.Authorization = `Token ${token}`;
    }
    const response = await fetch(path, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
    });
    if (!response.ok) {
        throw new Error(`请求 ${path} 失败：HTTP ${response.status}`);
    }
    const result = (await response.json()) as KernelResponse<T>;
    if (result.code !== 0) {
        throw new Error(result.msg || `请求 ${path} 失败（${result.code}）`);
    }
    return result.data;
}

export interface BlockTransaction {
    doOperations?: Array<{id?: string; action?: string}>;
}

export interface BlockInfo {
    rootID: string;
    rootTitle: string;
    rootIcon?: string;
    box: string;
    path: string;
}

export interface DocDirectoryEntry {
    id: string;
    name: string;
    path: string;
    subFileCount: number;
}

export async function getBlockKramdown(id: string): Promise<string> {
    const data = await post<{id: string; kramdown: string}>("/api/block/getBlockKramdown", {id});
    return data?.kramdown || "";
}

export async function getBlockInfo(id: string): Promise<BlockInfo | null> {
    try {
        return await post<BlockInfo>("/api/block/getBlockInfo", {id});
    } catch {
        return null;
    }
}

export async function getBlockRefText(id: string): Promise<string> {
    return post<string>("/api/block/getRefText", {id});
}

export interface BlockSuggestion {
    id: string;
    label: string;
    detail: string;
}

interface SearchBlockLike {
    id: string;
    content?: string;
    fcontent?: string;
    name?: string;
    hPath?: string;
    defPath?: string;
}

function blockSuggestion(block: SearchBlockLike): BlockSuggestion {
    const label = (block.content || block.fcontent || block.name || block.id)
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120) || block.id;
    return {
        id: block.id,
        label,
        detail: block.hPath || block.defPath || block.id,
    };
}

export async function searchBlockSuggestions(query: string): Promise<BlockSuggestion[]> {
    const keyword = query.trim();
    if (!keyword) {
        const blocks = await post<Array<SearchBlockLike | null>>("/api/block/getRecentUpdatedBlocks", {});
        return (blocks || []).filter((block): block is SearchBlockLike => Boolean(block)).slice(0, 20).map(blockSuggestion);
    }
    const data = await post<{blocks: Array<SearchBlockLike | null> | null}>("/api/search/fullTextSearchBlock", {
        query: keyword,
        pageSize: 20,
    });
    return (data.blocks || []).filter((block): block is SearchBlockLike => Boolean(block)).map(blockSuggestion);
}

export async function updateBlockMarkdown(id: string, markdown: string): Promise<void> {
    await post<BlockTransaction[]>("/api/block/updateBlock", {id, dataType: "markdown", data: markdown});
}

export async function insertBlockMarkdown(options: {
    data: string;
    parentID?: string;
    previousID?: string;
    nextID?: string;
}): Promise<string | undefined> {
    const result = await post<BlockTransaction[]>("/api/block/insertBlock", {
        dataType: "markdown",
        ...options,
    });
    const transaction = Array.isArray(result) ? result[0] : undefined;
    return transaction?.doOperations?.find((item) => item?.id)?.id;
}

export async function listDocDirectory(notebook: string, path: string): Promise<DocDirectoryEntry[]> {
    const data = await post<{files: Array<Omit<DocDirectoryEntry, "subFileCount"> & {subFileCount?: number} | null> | null}>(
        "/api/filetree/listDocsByPath",
        {notebook, path},
    );
    return (data.files || [])
        .filter((entry): entry is Omit<DocDirectoryEntry, "subFileCount"> & {subFileCount?: number} => Boolean(entry))
        .map((entry) => ({
            id: entry.id,
            name: entry.name || entry.id,
            path: entry.path,
            subFileCount: entry.subFileCount || 0,
        }));
}

function createDocId(): string {
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, "0");
    const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const suffix = Math.random().toString(36).slice(2, 9).padEnd(7, "0");
    return `${timestamp}-${suffix}`;
}

export async function createDocByParent(options: {
    notebook: string;
    parentID: string | null;
    title: string;
    markdown: string;
}): Promise<string> {
    const id = createDocId();
    const data = await post<{id: string}>("/api/filetree/createDocByParent", {
        id,
        notebook: options.notebook,
        parentID: options.parentID,
        title: {format: "plain", text: options.title},
        markdown: options.markdown,
    });
    return data.id;
}

export async function createDocWithMd(notebook: string, path: string, markdown: string): Promise<string> {
    return post<string>("/api/filetree/createDocWithMd", {notebook, path, markdown});
}

export async function setBlockAttrs(id: string, attrs: Record<string, string>): Promise<void> {
    await post<null>("/api/attr/setBlockAttrs", {id, attrs});
}

export async function getBlockAttrs(id: string): Promise<Record<string, string>> {
    try {
        return await post<Record<string, string>>("/api/attr/getBlockAttrs", {id});
    } catch {
        return {};
    }
}

export async function querySql<T = Record<string, unknown>>(stmt: string): Promise<T[]> {
    return post<T[]>("/api/query/sql", {stmt});
}

function sqlString(value: string): string {
    return `'${value.replaceAll("'", "''")}'`;
}

export async function getTypstCustomBlockIds(rootId: string): Promise<string[]> {
    if (!rootId) {
        return [];
    }
    const rows = await querySql<{id: string; markdown: string}>(
        `select id, markdown from blocks where root_id = ${sqlString(rootId)} and type = 'custom' order by sort, id`,
    );
    return rows
        .filter((row) => isTypstCustomBlockMarkdown(row.markdown))
        .map((row) => row.id);
}

export async function getFirstTypstCustomBlockId(rootId: string): Promise<string | undefined> {
    return (await getTypstCustomBlockIds(rootId))[0];
}
