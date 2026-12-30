import {defaultKeymap, history, historyKeymap, indentWithTab} from "@codemirror/commands";
import {autocompletion} from "@codemirror/autocomplete";
import {bracketMatching, indentOnInput} from "@codemirror/language";
import {EditorState} from "@codemirror/state";
import {
    drawSelection,
    dropCursor,
    EditorView,
    highlightActiveLine,
    highlightActiveLineGutter,
    highlightSpecialChars,
    keymap,
    lineNumbers,
} from "@codemirror/view";
import {typstSupport} from "./language";
import {createBlockReferenceCompletionSource, blockReferenceTriggerExtension} from "./block-references";
import {createTinymistEditorExtension} from "./tinymist-codemirror";
import type {TinyMistStatus} from "./tinymist";

export interface TypstEditorOptions {
    parent: HTMLElement;
    doc: string;
    readonly?: boolean;
    showLineNumbers?: boolean;
    tinymist?: {
        enabled: boolean;
        blockId: string;
        bibliography?: string;
        onStatus?: (status: TinyMistStatus) => void;
    };
    onChange?: (value: string) => void;
    onSave?: () => void;
}

export interface TypstEditorHandle {
    view: EditorView;
    getValue: () => string;
    setValue: (value: string) => void;
    focus: () => void;
    goToLine: (line?: number) => void;
    saveLsp: () => Promise<void>;
    updateLspBibliography: (bibliography: string) => void;
    destroy: () => void;
}

const editorTheme = EditorView.theme({
    "&": {
        height: "100%",
        fontSize: "14px",
        backgroundColor: "transparent",
        color: "var(--b3-theme-on-background)",
    },
    "&.cm-focused": {
        outline: "none",
    },
    ".cm-scroller": {
        fontFamily: "var(--b3-font-family-code, Consolas, 'JetBrains Mono', monospace)",
        lineHeight: "1.7",
        overflow: "auto",
    },
    ".cm-content": {
        padding: "14px 0 40px",
        caretColor: "var(--b3-theme-primary)",
    },
    ".cm-line": {
        padding: "0 16px 0 6px",
    },
    ".cm-gutters": {
        backgroundColor: "transparent",
        border: "none",
        color: "var(--b3-theme-on-surface-light)",
        paddingLeft: "6px",
    },
    ".cm-activeLine": {
        backgroundColor: "var(--b3-theme-surface-lighter)",
    },
    ".cm-activeLineGutter": {
        backgroundColor: "transparent",
        color: "var(--b3-theme-primary)",
    },
    ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": {
        backgroundColor: "var(--b3-theme-primary-lightest, rgba(53, 120, 229, .25))",
    },
    ".cm-cursor, .cm-dropCursor": {
        borderLeftColor: "var(--b3-theme-primary)",
    },
    ".cm-matchingBracket": {
        backgroundColor: "var(--b3-theme-primary-lightest)",
        outline: "1px solid var(--b3-theme-primary-lighter)",
    },
    ".cm-tooltip": {
        backgroundColor: "var(--b3-theme-background)",
        border: "1px solid var(--b3-border-color)",
    },
});

export function createTypstEditor(options: TypstEditorOptions): TypstEditorHandle {
    let saveHandler = options.onSave;
    const blockReferenceCompletion = createBlockReferenceCompletionSource(options.tinymist?.blockId);
    const tinymist = options.tinymist?.enabled
        ? createTinymistEditorExtension({
            blockId: options.tinymist.blockId,
            bibliography: options.tinymist.bibliography,
            completionSources: [blockReferenceCompletion],
            onStatus: options.tinymist.onStatus,
        })
        : null;
    const view = new EditorView({
        parent: options.parent,
        state: EditorState.create({
            doc: options.doc,
            extensions: [
                ...(options.showLineNumbers === false ? [] : [lineNumbers(), highlightActiveLineGutter()]),
                highlightSpecialChars(),
                history(),
                drawSelection(),
                dropCursor(),
                EditorState.allowMultipleSelections.of(true),
                EditorState.readOnly.of(Boolean(options.readonly)),
                EditorView.editable.of(!options.readonly),
                indentOnInput(),
                bracketMatching(),
                highlightActiveLine(),
                EditorView.lineWrapping,
                typstSupport(),
                blockReferenceTriggerExtension,
                ...(tinymist
                    ? [tinymist.extension]
                    : [autocompletion({override: [blockReferenceCompletion], activateOnTyping: true})]),
                editorTheme,
                keymap.of([
                    {
                        key: "Mod-s",
                        preventDefault: true,
                        run: () => {
                            saveHandler?.();
                            return true;
                        },
                    },
                    ...defaultKeymap,
                    ...historyKeymap,
                    indentWithTab,
                ]),
                EditorView.updateListener.of((update) => {
                    if (update.docChanged) {
                        options.onChange?.(update.state.doc.toString());
                    }
                }),
            ],
        }),
    });
    const tinymistConnection = tinymist?.connect(view);

    return {
        view,
        getValue: () => view.state.doc.toString(),
        setValue: (value: string) => {
            view.dispatch({
                changes: {from: 0, to: view.state.doc.length, insert: value},
            });
        },
        focus: () => view.focus(),
        goToLine: (line?: number) => {
            const target = Math.max(1, Math.min(view.state.doc.lines, line || 1));
            const lineInfo = view.state.doc.line(target);
            view.dispatch({
                selection: {anchor: lineInfo.from},
                effects: EditorView.scrollIntoView(lineInfo.from, {y: "center"}),
            });
            view.focus();
        },
        saveLsp: () => tinymistConnection?.save() || Promise.resolve(),
        updateLspBibliography: (bibliography) => tinymistConnection?.setBibliography(bibliography),
        destroy: () => {
            tinymistConnection?.destroy();
            view.destroy();
            saveHandler = undefined;
        },
    };
}
