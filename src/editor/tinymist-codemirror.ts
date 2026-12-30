import {
    autocompletion,
    snippet,
    type Completion,
    type CompletionSource,
} from "@codemirror/autocomplete";
import {lintGutter, linter, setDiagnosticsEffect, type Diagnostic} from "@codemirror/lint";
import type {Extension, Text} from "@codemirror/state";
import {activateHover, EditorView, hoverTooltip, type Tooltip} from "@codemirror/view";
import {markupText, type LspCompletionItem, type LspDiagnostic, type LspPosition} from "./lsp";
import {createSemanticHighlighter, type SemanticHighlighter} from "./semantic-highlights";
import {tinymistManager, type TinyMistStatus} from "./tinymist";

export interface TinymistEditorExtensionOptions {
    blockId: string;
    bibliography?: string;
    completionSources?: CompletionSource[];
    onStatus?: (status: TinyMistStatus) => void;
}

export interface TinymistConnection {
    destroy: () => void;
    save: () => Promise<void>;
    setBibliography: (bibliography: string) => void;
}

export function toLspPosition(doc: Text, offset: number): LspPosition {
    const line = doc.lineAt(Math.max(0, Math.min(doc.length, offset)));
    return {line: line.number - 1, character: offset - line.from};
}

function fromLspPosition(doc: Text, position: LspPosition): number {
    const line = doc.line(Math.max(1, Math.min(doc.lines, position.line + 1)));
    return Math.min(line.to, line.from + Math.max(0, position.character));
}

function documentationNode(documentation: NonNullable<LspCompletionItem["documentation"]>): HTMLElement {
    const node = document.createElement("div");
    node.className = "typst-lsp-documentation";
    node.textContent = markupText(documentation);
    return node;
}

function completionType(kind?: number): Completion["type"] {
    switch (kind) {
        case 2:
        case 3:
        case 4:
            return "function";
        case 5:
        case 10:
        case 12:
        case 20:
        case 21:
            return "property";
        case 6:
        case 7:
        case 8:
        case 9:
        case 13:
        case 22:
        case 25:
            return "class";
        case 14:
        case 15:
        case 24:
            return "keyword";
        case 16:
        case 17:
        case 18:
        case 19:
            return "text";
        default:
            return "variable";
    }
}

function toCompletion(item: LspCompletionItem): Completion {
    const insertText = item.insertText || item.label;
    const edit = item.textEdit;
    const apply = edit
        ? (view: EditorView) => {
            const from = fromLspPosition(view.state.doc, edit.start);
            const to = fromLspPosition(view.state.doc, edit.end);
            view.dispatch({
                changes: {from, to, insert: edit.newText},
                selection: {anchor: from + edit.newText.length},
            });
        }
        : item.insertTextFormat === 2
            ? snippet(insertText)
            : insertText;

    return {
        label: item.label,
        detail: item.detail,
        info: item.documentation ? () => documentationNode(item.documentation!) : undefined,
        type: completionType(item.kind),
        apply,
    };
}

function toDiagnostic(diagnostic: LspDiagnostic, doc: Text): Diagnostic {
    const severity = diagnostic.severity === 1
        ? "error"
        : diagnostic.severity === 2
            ? "warning"
            : "info";
    const from = fromLspPosition(doc, diagnostic.range.start);
    const to = Math.max(from, fromLspPosition(doc, diagnostic.range.end));
    return {
        from,
        to,
        severity,
        message: diagnostic.message,
        source: diagnostic.source || "TinyMist",
    };
}

function textTooltip(pos: number, text: string, className: string): Tooltip {
    return {
        pos,
        above: true,
        create() {
            const dom = document.createElement("div");
            dom.className = className;
            dom.textContent = text;
            return {dom};
        },
    };
}

export function createTinymistEditorExtension(options: TinymistEditorExtensionOptions): {
    extension: Extension;
    connect: (view: EditorView) => TinymistConnection;
} {
    let view: EditorView | null = null;
    let destroyed = false;
    let documentOpen = false;
    let semanticTimer: number | undefined;
    let semanticRequest = 0;
    const cleanup: Array<() => void> = [];

    let semanticHighlighter: SemanticHighlighter | null = null;

    const scheduleSemanticTokens = () => {
        if (!view || destroyed) {
            return;
        }
        window.clearTimeout(semanticTimer);
        semanticTimer = window.setTimeout(() => {
            if (!view || destroyed) {
                return;
            }
            const request = ++semanticRequest;
            void tinymistManager.semanticTokens(options.blockId).then((tokens) => {
                if (!view || destroyed || request !== semanticRequest) {
                    return;
                }
                semanticHighlighter?.update(tokens);
            }).catch(() => {
                // Semantic highlighting is supplementary; syntax highlighting remains active.
            });
        }, 300);
    };

    const completionSource: CompletionSource = async (context) => {
        if (!documentOpen) {
            return null;
        }
        try {
            const items = await tinymistManager.completion(options.blockId, toLspPosition(context.state.doc, context.pos));
            if (!items.length) {
                return null;
            }
            return {
                from: context.matchBefore(/[A-Za-z_][\w-]*/)?.from ?? context.pos,
                to: context.pos,
                options: items.map(toCompletion),
            };
        } catch {
            return null;
        }
    };

    const hover = hoverTooltip(async (editor, pos) => {
        if (!documentOpen) {
            return null;
        }
        const doc = editor.state.doc;
        const previous = doc.sliceString(Math.max(0, pos - 1), pos);
        if (previous === "(" || previous === ",") {
            try {
                const help = await tinymistManager.signatureHelp(options.blockId, toLspPosition(doc, pos));
                if (help?.signatures.length) {
                    const signature = help.signatures[help.activeSignature || 0];
                    const parameter = signature.parameters?.[help.activeParameter || 0];
                    const text = parameter?.documentation
                        ? `${signature.label}\n\n${markupText(parameter.documentation)}`
                        : signature.label;
                    return textTooltip(pos, text, "typst-lsp-signature");
                }
            } catch {
                return null;
            }
        }
        try {
            const result = await tinymistManager.hover(options.blockId, toLspPosition(doc, pos));
            return result ? textTooltip(pos, markupText(result.contents), "typst-lsp-hover") : null;
        } catch {
            return null;
        }
    }, {hoverTime: 250});

    const updateListener = EditorView.updateListener.of((update) => {
        if (!update.docChanged) {
            return;
        }
        if (documentOpen) {
            void tinymistManager.changeDocument(options.blockId, update.state.doc.toString()).catch((error) => {
                options.onStatus?.({
                    stage: "error",
                    detail: error instanceof Error ? error.message : String(error),
                });
            });
        }
        semanticHighlighter?.clear();
        scheduleSemanticTokens();
        const pos = update.state.selection.main.head;
        const previous = update.state.doc.sliceString(Math.max(0, pos - 1), pos);
        if (previous === "(" || previous === ",") {
            activateHover(update.view, pos, 1, {
                until: (transaction) => transaction.docChanged || Boolean(transaction.selection),
            });
        }
    });

    const extension: Extension = [
        autocompletion({override: [...(options.completionSources || []), completionSource], activateOnTyping: true}),
        linter(null),
        lintGutter(),
        hover,
        updateListener,
    ];

    return {
        extension,
        connect(editor) {
            view = editor;
            semanticHighlighter = createSemanticHighlighter(editor);
            cleanup.push(tinymistManager.onStatus((status) => options.onStatus?.(status)));
            cleanup.push(tinymistManager.onDiagnostics(options.blockId, (diagnostics) => {
                if (!view || destroyed) {
                    return;
                }
                view.dispatch({
                    effects: setDiagnosticsEffect.of(diagnostics.map((diagnostic) => toDiagnostic(diagnostic, view!.state.doc))),
                });
            }));
            const initialText = editor.state.doc.toString();
            void tinymistManager.openDocument(options.blockId, initialText, options.bibliography).then(() => {
                if (destroyed) {
                    void tinymistManager.closeDocument(options.blockId);
                    return;
                }
                documentOpen = true;
                const latestText = editor.state.doc.toString();
                if (latestText !== initialText) {
                    void tinymistManager.changeDocument(options.blockId, latestText);
                }
                const info = tinymistManager.getInfo();
                options.onStatus?.({
                    stage: "ready",
                    detail: `TinyMist ${info?.version || "已就绪"}`,
                });
                scheduleSemanticTokens();
            }).catch((error) => {
                if (!destroyed) {
                    options.onStatus?.({
                        stage: "error",
                        detail: error instanceof Error ? error.message : String(error),
                    });
                }
            });
            return {
                destroy: () => {
                    if (destroyed) {
                        return;
                    }
                    destroyed = true;
                    documentOpen = false;
                    window.clearTimeout(semanticTimer);
                    cleanup.forEach((dispose) => dispose());
                    cleanup.length = 0;
                    semanticHighlighter?.destroy();
                    semanticHighlighter = null;
                    void tinymistManager.closeDocument(options.blockId);
                    view = null;
                },
                save: () => tinymistManager.saveDocument(options.blockId),
                setBibliography: (bibliography) => {
                    void tinymistManager.setDocumentBibliography(options.blockId, bibliography);
                },
            };
        },
    };
}
