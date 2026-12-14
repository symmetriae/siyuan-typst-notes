export interface LspPosition {
    line: number;
    character: number;
}

export interface LspRange {
    start: LspPosition;
    end: LspPosition;
}

export interface LspDiagnostic {
    range: LspRange;
    severity?: 1 | 2 | 3 | 4;
    message: string;
    source?: string;
}

export interface LspCompletionItem {
    label: string;
    kind?: number;
    detail?: string;
    documentation?: string | {kind: "markdown" | "plaintext"; value: string};
    insertText?: string;
    insertTextFormat?: 1 | 2;
    textEdit?: LspRange & {newText: string};
}

export interface LspHover {
    contents: string | {kind: "markdown" | "plaintext"; value: string} | Array<string | {kind: "markdown" | "plaintext"; value: string}>;
}

export interface LspSignatureHelp {
    signatures: Array<{
        label: string;
        documentation?: string | {kind: "markdown" | "plaintext"; value: string};
        parameters?: Array<{label: string; documentation?: string | {kind: "markdown" | "plaintext"; value: string}}>;
    }>;
    activeSignature?: number;
    activeParameter?: number;
}

export interface LspSemanticTokens {
    data: number[];
}

export interface LspMessage {
    jsonrpc: "2.0";
    id?: number | string | null;
    method?: string;
    params?: unknown;
    result?: unknown;
    error?: {
        code: number;
        message: string;
        data?: unknown;
    };
}

export interface SemanticToken {
    line: number;
    start: number;
    length: number;
    type: string;
    modifiers: string[];
}

function concatBytes(left: Uint8Array, right: Uint8Array): Uint8Array {
    const result = new Uint8Array(left.length + right.length);
    result.set(left, 0);
    result.set(right, left.length);
    return result;
}

function findHeaderEnd(data: Uint8Array): {start: number; separator: number} | null {
    for (let index = 0; index < data.length; index++) {
        if (data[index] === 13 && data[index + 1] === 10 && data[index + 2] === 13 && data[index + 3] === 10) {
            return {start: index, separator: 4};
        }
        if (data[index] === 10 && data[index + 1] === 10) {
            return {start: index, separator: 2};
        }
    }
    return null;
}

export class LspMessageParser {
    private buffer: Uint8Array = new Uint8Array(0);
    private readonly encoder = new TextEncoder();
    private readonly decoder = new TextDecoder();

    push(chunk: Uint8Array | string): LspMessage[] {
        const data = typeof chunk === "string" ? this.encoder.encode(chunk) : chunk;
        this.buffer = this.buffer.length ? concatBytes(this.buffer, data) : new Uint8Array(data);
        const messages: LspMessage[] = [];

        while (true) {
            const header = findHeaderEnd(this.buffer);
            if (!header) {
                break;
            }

            const headerText = this.decoder.decode(this.buffer.subarray(0, header.start));
            const match = /(?:^|\r?\n)content-length\s*:\s*(\d+)/i.exec(headerText);
            if (!match) {
                this.buffer = this.buffer.subarray(header.start + header.separator);
                continue;
            }

            const length = Number(match[1]);
            const bodyStart = header.start + header.separator;
            if (this.buffer.length < bodyStart + length) {
                break;
            }

            const body = this.decoder.decode(this.buffer.subarray(bodyStart, bodyStart + length));
            this.buffer = this.buffer.subarray(bodyStart + length);
            if (!body.trim()) {
                continue;
            }
            try {
                messages.push(JSON.parse(body) as LspMessage);
            } catch {
                // Ignore malformed messages and keep parsing the next frame.
            }
        }

        return messages;
    }
}

export function encodeLspMessage(message: LspMessage): Uint8Array {
    const body = new TextEncoder().encode(JSON.stringify(message));
    const header = new TextEncoder().encode(`Content-Length: ${body.length}\r\n\r\n`);
    return concatBytes(header, body);
}

export function decodeSemanticTokens(data: number[], tokenTypes: string[], tokenModifiers: string[]): SemanticToken[] {
    const tokens: SemanticToken[] = [];
    let line = 0;
    let start = 0;

    for (let index = 0; index + 4 < data.length; index += 5) {
        line += data[index];
        start = data[index] === 0 ? start + data[index + 1] : data[index + 1];
        const length = data[index + 2];
        const typeIndex = data[index + 3];
        const modifierMask = data[index + 4];
        const modifiers: string[] = [];
        for (let bit = 0; bit < tokenModifiers.length; bit++) {
            if (modifierMask & (1 << bit)) {
                modifiers.push(tokenModifiers[bit]);
            }
        }
        tokens.push({
            line,
            start,
            length,
            type: tokenTypes[typeIndex] || "token",
            modifiers,
        });
    }

    return tokens;
}

export function markupText(value: string | {kind: string; value: string} | Array<string | {kind: string; value: string}>): string {
    if (typeof value === "string") {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map((item) => markupText(item)).join("\n\n");
    }
    return value.value;
}
