import {getActiveEditor, getAllEditor} from "siyuan";
import type {Protyle} from "siyuan";

export interface EditorContext {
    protyle: Protyle;
    /** Root document id. */
    docId: string;
    /** Currently focused block id. */
    blockId: string;
    notebookId: string;
}

export function activeEditor(): Protyle | undefined {
    const active = getActiveEditor();
    if (active) {
        return active;
    }
    const all = getAllEditor();
    return all.length ? all[all.length - 1] : undefined;
}

export function editorContext(protyle?: Protyle): EditorContext | undefined {
    const instance = protyle || activeEditor();
    if (!instance || !instance.protyle) {
        return undefined;
    }
    const block = instance.protyle.block;
    const docId = block.rootID;
    if (!docId) {
        return undefined;
    }
    return {
        protyle: instance,
        docId,
        blockId: block.id || docId,
        notebookId: instance.protyle.notebookId || "",
    };
}

export function isReadonly(): boolean {
    return Boolean(window.siyuan?.config?.readonly || window.siyuan?.isPublish);
}

export function currentNotebookId(): string {
    const context = editorContext();
    if (context?.notebookId) {
        return context.notebookId;
    }
    return window.siyuan?.notebooks?.[0]?.id || "";
}
