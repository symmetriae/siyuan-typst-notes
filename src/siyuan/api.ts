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

export async function getFirstCustomBlockId(rootId: string): Promise<string | undefined> {
    const rows = await querySql<{id: string}>(`select id from blocks where root_id = '${rootId}' and type = 'custom' limit 1`);
    return rows[0]?.id;
}
