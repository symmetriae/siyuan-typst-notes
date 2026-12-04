import {parentPort, workerData} from "node:worker_threads";

// Minimal browser-worker shim so the exact plugin worker file can run under Node.
globalThis.self = {
    postMessage(message, transfer) {
        parentPort.postMessage(message, transfer);
    },
};

await import(workerData.workerUrl);

parentPort.on("message", (data) => {
    globalThis.self.onmessage?.({data});
});
