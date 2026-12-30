import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname, join, normalize} from "node:path";
import {Worker} from "node:worker_threads";

const root = new URL("../dist/", import.meta.url);
const mime = {
    ".js": "text/javascript",
    ".wasm": "application/wasm",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".json": "application/json",
};

const server = createServer(async (req, res) => {
    try {
        const urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
        const relative = normalize(urlPath).replace(/^([/\\])+/, "");
        const file = join(root.pathname.replace(/^\/([A-Za-z]:)/, "$1"), relative);
        const data = await readFile(file);
        res.writeHead(200, {"Content-Type": mime[extname(file)] || "application/octet-stream"});
        res.end(data);
    } catch (error) {
        res.writeHead(404);
        res.end(String(error));
    }
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;

const worker = new Worker(new URL("./worker-harness.mjs", import.meta.url), {
    workerData: {workerUrl: new URL("../dist/typst-worker.js", import.meta.url).href},
});

let readyResolve;
const ready = new Promise((resolve) => {
    readyResolve = resolve;
});
let resultResolve;
let resultReject;
const result = new Promise((resolve, reject) => {
    resultResolve = resolve;
    resultReject = reject;
});
let bibliographyResultResolve;
const bibliographyResult = new Promise((resolve) => {
    bibliographyResultResolve = resolve;
});

worker.on("message", (message) => {
    if (message.type === "ready") {
        readyResolve(message);
    } else if (message.type === "init-error") {
        readyResolve(null);
        resultReject(new Error(message.message));
    } else if (message.type === "result") {
        if (message.id === 2) {
            bibliographyResultResolve(message);
        } else {
            resultResolve(message);
        }
    } else if (message.type === "status") {
        if (message.stage === "wasm") {
            console.log("status: loading wasm");
        } else if (message.stage === "fonts") {
            process.stdout.write(`\rstatus: fonts ${message.current}/${message.total} ${message.font}          `);
        }
    }
});
worker.on("error", (error) => resultReject(error));

worker.postMessage({
    type: "init",
    wasmUrl: `${base}vendor/typst_wasm_bg.wasm`,
    fontUrls: [
        "NotoSansSC-VF.ttf",
        "NewCMMath-Regular.otf",
        "DejaVuSansMono.ttf",
        "DejaVuSansMono-Bold.ttf",
        "LibertinusSerif-Regular.otf",
        "LibertinusSerif-Bold.otf",
        "LibertinusSerif-Italic.otf",
        "LibertinusSerif-BoldItalic.otf",
    ].map((file) => `${base}fonts/${file}`),
});

const readyMessage = await ready;
if (!readyMessage) {
    console.error("engine failed to initialize");
    process.exitCode = 1;
} else {
    console.log(`engine ready: typst bindings ${readyMessage.typstVersion}`);
    const source = `#set page(width: 130mm, height: auto, margin: 14mm)
#set text(size: 10.5pt, lang: "zh")

= Typst 在思源中排版

这是一段 *粗体中文* 与 _斜体中文_，公式 $a^2+b^2=c^2$。

$ integral_0^1 x^2 dif x = 1/3 $

\`\`\`rust
fn main() { println!("hello"); }
\`\`\`
`;
    const started = Date.now();
    worker.postMessage({type: "compile", id: 1, format: "svg", source});
    const message = await result;
    console.log(`\ncompile ${Date.now() - started} ms, ok=${message.ok}, pages=${message.svg?.length}`);
    console.log("diagnostics", message.diagnostics);
    if (!message.ok) {
        process.exitCode = 1;
    } else {
        process.stdout.write(`first page bytes: ${message.svg[0].length}\n`);
        const bibliography = `@article{einstein1905,
  title = {Zur Elektrodynamik bewegter K{\\"o}rper},
  author = {Einstein, Albert},
  journal = {Annalen der Physik},
  year = {1905}
}`;
        const citationSource = `= References

Cite @einstein1905.

#bibliography("references.bib", style: "ieee")`;
        worker.postMessage({
            type: "compile",
            id: 2,
            format: "svg",
            source: citationSource,
            bibliography,
        });
        const citationMessage = await bibliographyResult;
        console.log(`bibliography compile ok=${citationMessage.ok}, pages=${citationMessage.svg?.length}`);
        console.log("bibliography diagnostics", citationMessage.diagnostics);
        if (!citationMessage.ok) {
            process.exitCode = 1;
        }
    }
}

worker.terminate();
server.close();
