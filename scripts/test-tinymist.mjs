import {createRequire} from "node:module";

const require = createRequire(import.meta.url);
globalThis.window = {require};

const {tinymistManager} = await import("../src/editor/tinymist.ts");
const executable = process.env.TINYMIST_PATH || "tinymist";
tinymistManager.configure({enabled: true, executable});

const info = await tinymistManager.detect(true);
if (!info.available) {
    console.log(`TinyMist unavailable: ${info.error}`);
    process.exitCode = 0;
} else {
    console.log(`TinyMist ${info.version || ""} ${info.path}`);
    const blockId = "tinymist-smoke-test";
    try {
        await tinymistManager.openDocument(blockId, '= Hello\n\n#text("Typst")\n');
        await new Promise((resolve) => setTimeout(resolve, 500));
        const completions = await tinymistManager.completion(blockId, {line: 2, character: 1});
        const hover = await tinymistManager.hover(blockId, {line: 2, character: 2});
        const signature = await tinymistManager.signatureHelp(blockId, {line: 2, character: 5});
        const tokens = await tinymistManager.semanticTokens(blockId);
        console.log(`completions=${completions.length}, hover=${Boolean(hover)}, signature=${Boolean(signature)}, semanticTokens=${tokens.length}`);
        if (!completions.length || !hover || !signature || !tokens.length) {
            process.exitCode = 1;
        }

        let resolveDiagnostics;
        const diagnosticsPromise = new Promise((resolve) => {
            resolveDiagnostics = resolve;
        });
        const unsubscribe = tinymistManager.onDiagnostics(blockId, (diagnostics) => {
            if (diagnostics.length) {
                resolveDiagnostics(diagnostics);
            }
        });
        try {
            await tinymistManager.changeDocument(blockId, "= Diagnostics\n\n#definitelyUnknownFunction()\n");
            const diagnostics = await Promise.race([
                diagnosticsPromise,
                new Promise((resolve) => setTimeout(() => resolve([]), 10_000)),
            ]);
            console.log(`diagnostics=${diagnostics.length}`);
            if (!diagnostics.length) {
                process.exitCode = 1;
            }
        } finally {
            unsubscribe();
        }
    } finally {
        await tinymistManager.closeDocument(blockId);
        await tinymistManager.stop();
    }
}
