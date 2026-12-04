import {readdir, readFile, stat, writeFile} from "node:fs/promises";
import {join, relative, resolve} from "node:path";
import {zipSync} from "fflate";

const root = resolve("dist");
const files = {};

async function walk(dir) {
    const entries = await readdir(dir, {withFileTypes: true});
    for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            await walk(full);
        } else if (entry.isFile()) {
            files[relative(root, full).replaceAll("\\", "/")] = new Uint8Array(await readFile(full));
        }
    }
}

await walk(root);
const zipped = zipSync(files, {level: 6});
await writeFile("siyuan-typst-notes.zip", zipped);
const size = (await stat("siyuan-typst-notes.zip")).size;
console.log(`[typst] ${Object.keys(files).length} files -> siyuan-typst-notes.zip (${(size / 1024 / 1024).toFixed(1)} MB)`);
