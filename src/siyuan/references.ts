import type {TypstDiagnostic} from "../constants";
import {getBlockRefText} from "./api";

export interface BlockReference {
    id: string;
    anchor: string;
    start: number;
    end: number;
    line: number;
    column: number;
}

export interface ResolvedBlockReferences {
    source: string;
    references: BlockReference[];
    diagnostics: TypstDiagnostic[];
}

const BLOCK_REFERENCE = /\(\(([0-9]{14}-[a-zA-Z0-9]+)(?:\s+"([^"]*)")?\)\)/g;

export function parseBlockReferences(source: string): BlockReference[] {
    const references: BlockReference[] = [];
    for (const match of source.matchAll(BLOCK_REFERENCE)) {
        const start = match.index || 0;
        const prefix = source.slice(0, start);
        const line = prefix.split("\n").length;
        const column = start - prefix.lastIndexOf("\n");
        references.push({
            id: match[1],
            anchor: match[2] || "",
            start,
            end: start + match[0].length,
            line,
            column,
        });
    }
    return references;
}

export function escapeTypstText(value: string): string {
    return value
        .replaceAll("\\", "\\\\")
        .replaceAll("#", "\\#")
        .replaceAll("$", "\\$")
        .replaceAll("[", "\\[")
        .replaceAll("]", "\\]")
        .replaceAll("<", "\\<")
        .replaceAll(">", "\\>")
        .replaceAll("@", "\\@")
        .replaceAll("*", "\\*")
        .replaceAll("_", "\\_");
}

export async function resolveBlockReferences(
    source: string,
    resolveText: (id: string) => Promise<string> = getBlockRefText,
): Promise<ResolvedBlockReferences> {
    const references = parseBlockReferences(source);
    if (!references.length) {
        return {source, references, diagnostics: []};
    }

    const diagnostics: TypstDiagnostic[] = [];
    let output = "";
    let previousEnd = 0;
    for (const reference of references) {
        output += source.slice(previousEnd, reference.start);
        let text = reference.anchor;
        if (!text) {
            try {
                text = await resolveText(reference.id);
            } catch {
                diagnostics.push({
                    severity: "warning",
                    message: `无法解析块引用 ${reference.id}，已使用占位文本。`,
                    path: "main.typ",
                    line: reference.line,
                    column: reference.column,
                    hints: [],
                });
            }
        }
        if (!text.trim()) {
            text = `块引用 ${reference.id}`;
        }
        output += `#link("siyuan://blocks/${reference.id}")[${escapeTypstText(text)}]`;
        previousEnd = reference.end;
    }
    output += source.slice(previousEnd);
    return {source: output, references, diagnostics};
}
