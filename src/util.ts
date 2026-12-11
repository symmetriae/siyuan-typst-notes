/** Stable 53-bit string hash, used as an in-memory compile cache key. */
export function hashString(input: string): string {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < input.length; i++) {
        const ch = input.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function debounce<T extends (...args: any[]) => void>(fn: T, wait: number) {
    let timer: number | undefined;
    const wrapped = (...args: Parameters<T>) => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => fn(...args), wait);
    };
    wrapped.cancel = () => window.clearTimeout(timer);
    return wrapped;
}

export interface SerialQueue {
    run<T>(task: () => Promise<T>): Promise<T>;
    flush: () => Promise<void>;
}

export function createSerialQueue(): SerialQueue {
    let tail: Promise<unknown> = Promise.resolve();
    return {
        run<T>(task: () => Promise<T>): Promise<T> {
            const result = tail.then(task, task);
            tail = result.then(() => undefined, () => undefined);
            return result;
        },
        flush: () => tail.then(() => undefined),
    };
}

export function escapeHtml(value: string): string {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

export function formatDuration(ms: number): string {
    if (ms < 1000) {
        return `${Math.round(ms)} ms`;
    }
    return `${(ms / 1000).toFixed(1)} s`;
}

export function sanitizeFileName(name: string): string {
    return name.replace(/[\\/:*?"<>|]/g, "_").trim() || "typst";
}
