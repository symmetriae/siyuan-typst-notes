import {getFrontend, openMobileFileById, openTab} from "siyuan";
import {PLUGIN_NAME} from "../constants";

const BLOCK_LINK = /^siyuan:\/\/blocks\/([0-9]{14}-[a-zA-Z0-9]+)$/;
type SiYuanApp = Parameters<typeof openTab>[0]["app"];

export function blockIdFromLink(href: string): string | null {
    return BLOCK_LINK.exec(href)?.[1] || null;
}

export function openBlockLink(href: string): void {
    const id = blockIdFromLink(href);
    if (!id) {
        return;
    }
    const app = (window.siyuan as unknown as {
        ws?: {app?: {plugins?: Array<{name: string}>}};
    }).ws?.app?.plugins?.find((plugin) => plugin.name === PLUGIN_NAME) as SiYuanApp | undefined;
    if (!app) {
        return;
    }
    if (getFrontend().endsWith("mobile")) {
        openMobileFileById(app, id);
    } else {
        openTab({app, doc: {id, zoomIn: true}});
    }
}
