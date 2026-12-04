import {HighlightStyle, LanguageSupport, StreamLanguage, syntaxHighlighting} from "@codemirror/language";
import {tags as t} from "@lezer/highlight";

interface TypstState {
    blockComment: boolean;
    math: boolean;
    raw: boolean;
}

const KEYWORDS = new Set([
    "let", "set", "show", "import", "include", "if", "else", "for", "while", "return",
    "context", "function", "none", "auto", "true", "false", "and", "or", "not", "in",
]);

/**
 * A compact Typst tokenizer for CodeMirror 6. It is not a full parser; it covers
 * the constructs people actually read while writing: markup headings, lists,
 * #commands, math, strings, raw blocks and comments.
 */
export const typstLanguage = StreamLanguage.define<TypstState>({
    name: "typst",
    startState: () => ({blockComment: false, math: false, raw: false}),
    token(stream, state) {
        if (state.blockComment) {
            if (stream.match("*/")) {
                state.blockComment = false;
            } else {
                stream.next();
            }
            return "comment";
        }
        if (stream.eatSpace()) {
            return null;
        }
        if (stream.match("//")) {
            stream.skipToEnd();
            return "comment";
        }
        if (stream.match("/*")) {
            state.blockComment = true;
            return "comment";
        }
        if (stream.sol()) {
            if (stream.match(/=+\s/)) {
                stream.skipToEnd();
                return "heading";
            }
            if (stream.match(/[-+]\s/)) {
                return "punctuation";
            }
            if (stream.match(/\d+\.\s/)) {
                return "punctuation";
            }
        }
        if (stream.match("```")) {
            if (state.raw) {
                state.raw = false;
                return "string";
            }
            state.raw = true;
            stream.skipToEnd();
            return "string";
        }
        if (state.raw) {
            stream.skipToEnd();
            return "string";
        }
        if (stream.peek() === "`") {
            stream.next();
            while (!stream.eol()) {
                if (stream.next() === "`") {
                    break;
                }
            }
            return "string";
        }
        if (stream.peek() === "$") {
            stream.next();
            state.math = !state.math;
            return "string";
        }
        if (state.math) {
            stream.next();
            return "string";
        }
        if (stream.peek() === '"') {
            stream.next();
            let escaped = false;
            while (!stream.eol()) {
                const ch = stream.next();
                if (escaped) {
                    escaped = false;
                } else if (ch === "\\") {
                    escaped = true;
                } else if (ch === '"') {
                    break;
                }
            }
            return "string";
        }
        if (stream.match(/^#[A-Za-z_][\w-]*/)) {
            const word = stream.current().slice(1);
            return KEYWORDS.has(word) ? "keyword" : "function";
        }
        if (stream.match(/^@[A-Za-z_][\w:.-]*/)) {
            return "link";
        }
        if (stream.match(/^<[A-Za-z_][\w:.-]*>/)) {
            return "labelName";
        }
        if (stream.match(/^\d+(?:\.\d+)?(?:pt|mm|cm|in|em|fr|deg|rad|s|ms|%)?/)) {
            return "number";
        }
        if (stream.match(/^[{}()[\]]/)) {
            return "bracket";
        }
        if (stream.match(/^[=+\-*/<>!&|:]+/)) {
            return "operator";
        }
        if (stream.match(/^[A-Za-z_][\w-]*/)) {
            return "variableName";
        }
        stream.next();
        return null;
    },
});

const typstHighlightStyle = HighlightStyle.define([
    {tag: t.heading, color: "var(--b3-theme-primary)", fontWeight: "600"},
    {tag: t.keyword, color: "var(--b3-theme-error)"},
    {tag: t.function(t.variableName), color: "var(--b3-theme-secondary)"},
    {tag: t.string, color: "var(--b3-theme-success)"},
    {tag: t.comment, color: "var(--b3-theme-on-surface-light)", fontStyle: "italic"},
    {tag: t.number, color: "var(--b3-theme-warning)"},
    {tag: t.operator, color: "var(--b3-theme-error)"},
    {tag: t.link, color: "var(--b3-theme-primary)", textDecoration: "underline"},
    {tag: t.labelName, color: "var(--b3-theme-secondary)"},
    {tag: t.bracket, color: "var(--b3-theme-on-surface)"},
]);

export function typstSupport(): LanguageSupport {
    return new LanguageSupport(typstLanguage, [syntaxHighlighting(typstHighlightStyle)]);
}
