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
// SiYuan Bazaar expects the GitHub Release asset to be named package.zip.
await writeFile("package.zip", zipped);
await writeFile("siyuan-typst-notes.zip", zipped);
const size = (await stat("package.zip")).size;
console.log(`[typst] ${Object.keys(files).length} files -> package.zip (${(size / 1024 / 1024).toFixed(1)} MB)`);
