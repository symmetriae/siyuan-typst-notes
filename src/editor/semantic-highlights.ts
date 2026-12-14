import type {EditorView} from "@codemirror/view";
import type {SemanticToken} from "./lsp";

interface CssHighlight {
    add(range: Range): void;
    clear(): void;
}

interface CssHighlightApi {
    highlights: Map<string, CssHighlight>;
    Highlight: new (...ranges: Range[]) => CssHighlight;
}

export interface SemanticHighlighter {
    update: (tokens: SemanticToken[]) => void;
    clear: () => void;
    destroy: () => void;
}

const TOKEN_COLORS: Record<string, string> = {
    keyword: "var(--b3-theme-error)",
    operator: "var(--b3-theme-error)",
    function: "var(--b3-theme-secondary)",
    method: "var(--b3-theme-secondary)",
    macro: "var(--b3-theme-secondary)",
    string: "var(--b3-theme-success)",
    literal: "var(--b3-theme-success)",
    boolean: "var(--b3-theme-success)",
    number: "var(--b3-theme-warning)",
    enumMember: "var(--b3-theme-warning)",
    constant: "var(--b3-theme-warning)",
    comment: "var(--b3-theme-on-surface-light)",
    type: "var(--b3-theme-primary)",
    class: "var(--b3-theme-primary)",
    struct: "var(--b3-theme-primary)",
    interface: "var(--b3-theme-primary)",
    enum: "var(--b3-theme-primary)",
    typeParameter: "var(--b3-theme-primary)",
};

let nextHighlighterId = 0;

function getCssHighlightApi(): CssHighlightApi | null {
    const css = globalThis.CSS as typeof CSS & {highlights?: Map<string, CssHighlight>};
    const Highlight = (globalThis as unknown as {Highlight?: new (...ranges: Range[]) => CssHighlight}).Highlight;
    if (!css?.highlights || !Highlight) {
        return null;
    }
    return {highlights: css.highlights, Highlight};
}

function sanitize(value: string): string {
    return value.replace(/[^a-zA-Z0-9_-]/g, "-");
}

export function semanticTokenKey(type: string, modifiers: string[]): string {
    return [sanitize(type), ...Array.from(new Set(modifiers)).sort().map(sanitize)].join("--");
}

export function semanticTokenCss(type: string, modifiers: string[]): string {
    const declarations: string[] = [];
    const color = TOKEN_COLORS[type];
    if (color) {
        declarations.push(`color:${color}`);
    }
    if (type === "comment") {
        declarations.push("font-style:italic");
    }
    if (type === "error") {
        declarations.push("text-decoration:underline wavy var(--b3-theme-error)");
    }
    if (modifiers.includes("deprecated")) {
        declarations.push("text-decoration:line-through");
    }
    return declarations.join(";");
}

// CSS highlights leave CodeMirror's DOM untouched. Mark decorations can redraw a
// line and desynchronize the native selection when identical inline math repeats.
export function createSemanticHighlighter(view: EditorView): SemanticHighlighter {
    const api = getCssHighlightApi();
    if (!api) {
        return {update: () => undefined, clear: () => undefined, destroy: () => undefined};
    }

    const id = `typst-lsp-${++nextHighlighterId}`;
    const style = document.createElement("style");
    style.dataset.typstLspHighlights = id;
    document.head.append(style);
    const active = new Set<string>();

    const clear = () => {
        active.forEach((name) => api.highlights.delete(name));
        active.clear();
        style.textContent = "";
    };

    return {
        update(tokens) {
            clear();
            const positioned = tokens.map((token) => {
                const line = view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, token.line + 1)));
                const from = Math.min(line.to, line.from + Math.max(0, token.start));
                const to = Math.min(line.to, from + Math.max(0, token.length));
                return {token, from, to};
            }).filter((item) => item.to > item.from).sort((left, right) => left.from - right.from);

            const groups = new Map<string, {ranges: Range[]; css: string}>();
            let previousTo = -1;
            for (const {token, from, to} of positioned) {
                if (from < previousTo) {
                    continue;
                }
                previousTo = to;
                const css = semanticTokenCss(token.type, token.modifiers);
                if (!css) {
                    continue;
                }
                const key = semanticTokenKey(token.type, token.modifiers);
                let group = groups.get(key);
                if (!group) {
                    group = {ranges: [], css};
                    groups.set(key, group);
                }
                try {
                    const start = view.domAtPos(from, 1);
                    const end = view.domAtPos(to, -1);
                    const range = document.createRange();
                    range.setStart(start.node, start.offset);
                    range.setEnd(end.node, end.offset);
                    group.ranges.push(range);
                } catch {
                    // A concurrent editor update can invalidate a DOM range.
                }
            }

            const rules: string[] = [];
            groups.forEach((group, key) => {
                if (!group.ranges.length) {
                    return;
                }
                const name = `${id}-${key}`;
                api.highlights.set(name, new api.Highlight(...group.ranges));
                active.add(name);
                rules.push(`::highlight(${name}){${group.css}}`);
            });
            style.textContent = rules.join("\n");
        },
        clear,
        destroy() {
            clear();
            style.remove();
        },
    };
}
