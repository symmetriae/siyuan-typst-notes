import type {CompletionSource} from "@codemirror/autocomplete";
import {startCompletion} from "@codemirror/autocomplete";
import type {Extension} from "@codemirror/state";
import {EditorView} from "@codemirror/view";
import {searchBlockSuggestions} from "../siyuan/api";

const QUERY_LIMIT = 256;
const CACHE_LIMIT = 50;

function positionBlockReferenceTooltip(view: EditorView, position: number): boolean {
    const listId = view.contentDOM.getAttribute("aria-controls");
    const list = listId ? view.dom.ownerDocument.getElementById(listId) : null;
    const tooltip = list?.closest<HTMLElement>(".cm-tooltip-autocomplete");
    if (!tooltip) {
        return false;
    }
    const rect = tooltip.getBoundingClientRect();
    if (!rect.width || !rect.height) {
        return false;
    }
    const win = view.dom.ownerDocument.defaultView || window;
    if (rect.top >= 0 && rect.bottom <= win.innerHeight) {
        return true;
    }
    const coords = view.coordsAtPos(position, -1) || view.coordsAtPos(position, 1);
    if (!coords) {
        return false;
    }
    const fixed = win.getComputedStyle(tooltip).position === "fixed";
    const offsetX = fixed ? 0 : win.scrollX;
    const offsetY = fixed ? 0 : win.scrollY;
    const left = Math.max(8, Math.min(win.innerWidth - rect.width - 8, coords.left + offsetX));
    const below = coords.bottom + offsetY + 4;
    const top = below + rect.height <= win.innerHeight - 8
        ? below
        : Math.max(8, coords.top + offsetY - rect.height - 4);
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${Math.min(top, win.innerHeight - rect.height - 8)}px`;
    return true;
}

export const blockReferenceTriggerExtension: Extension = EditorView.updateListener.of((update) => {
    if (!update.docChanged) {
        return;
    }
    const position = update.state.selection.main.head;
    if (update.state.doc.sliceString(Math.max(0, position - 2), position) === "((") {
        window.setTimeout(() => {
            startCompletion(update.view);
            window.setTimeout(() => update.view.requestMeasure(), 50);
            let attempts = 0;
            const reposition = () => {
                if (positionBlockReferenceTooltip(update.view, Math.max(0, position - 1))) {
                    return;
                }
                if (++attempts < 10) {
                    window.setTimeout(reposition, 50);
                }
            };
            window.setTimeout(reposition, 200);
        }, 150);
    }
});

export function createBlockReferenceCompletionSource(excludeBlockId?: string): CompletionSource {
    const cache = new Map<string, Awaited<ReturnType<typeof searchBlockSuggestions>>>();

    return async (context) => {
        const before = context.state.doc.sliceString(Math.max(0, context.pos - QUERY_LIMIT), context.pos);
        const match = /\(\(([^)"\n]*)$/.exec(before);
        if (!match) {
            return null;
        }
        const query = match[1];
        let suggestions = cache.get(query);
        if (!suggestions) {
            try {
                suggestions = await searchBlockSuggestions(query);
            } catch {
                return null;
            }
            cache.set(query, suggestions);
            while (cache.size > CACHE_LIMIT) {
                const oldest = cache.keys().next().value;
                if (oldest === undefined) {
                    break;
                }
                cache.delete(oldest);
            }
        }

        const options = suggestions
            .filter((item) => item.id !== excludeBlockId)
            .map((item, index) => {
                const text = `((${item.id} "${item.label.replaceAll('"', "'").replace(/\s+/g, " ").trim()}"))`;
                return {
                    label: item.label,
                    detail: item.detail,
                    type: "reference" as const,
                    sortText: String(index).padStart(4, "0"),
                    boost: 1,
                    apply: (view: EditorView) => {
                        const position = view.state.selection.main.head;
                        const before = view.state.doc.sliceString(Math.max(0, position - QUERY_LIMIT), position);
                        const trigger = /\(\(([^)"\n]*)$/.exec(before);
                        const from = trigger ? position - trigger[0].length : Math.max(0, position - 2);
                        view.dispatch({
                            changes: {from, to: position, insert: text},
                            selection: {anchor: from + text.length},
                        });
                    },
                };
            });
        return options.length
            ? {from: context.pos - 1, to: context.pos - 1, options}
            : null;
    };
}
