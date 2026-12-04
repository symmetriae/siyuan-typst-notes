import {copyFile, mkdir, readdir, stat, writeFile} from "node:fs/promises";
import {existsSync} from "node:fs";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const typstPackage = join(root, "node_modules", "@jsfi", "typst-wasm");

async function copy(source, target) {
    await mkdir(dirname(target), {recursive: true});
    await copyFile(source, target);
}

async function ensureDir(path) {
    await mkdir(path, {recursive: true});
}

function formatSize(bytes) {
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function main() {
    if (!existsSync(typstPackage)) {
        throw new Error("缺少 @jsfi/typst-wasm，请先运行 npm install。");
    }
    await ensureDir(join(root, "public", "vendor"));
    await ensureDir(join(root, "public", "fonts"));
    await ensureDir(join(root, "public", "licenses"));
    await ensureDir(join(root, "assets", "fonts"));

    await copy(join(typstPackage, "typst_wasm.js"), join(root, "public", "vendor", "typst_wasm.js"));
    await copy(join(typstPackage, "typst_wasm_bg.wasm"), join(root, "public", "vendor", "typst_wasm_bg.wasm"));
    await copy(join(typstPackage, "THIRD_PARTY_LICENSES.md"), join(root, "public", "licenses", "typst-wasm.txt"));

    const fontSources = [
        ["NewCMMath-Regular.otf", join(typstPackage, "fonts", "NewCMMath-Regular.otf")],
        ["DejaVuSansMono.ttf", join(typstPackage, "fonts", "DejaVuSansMono.ttf")],
        ["DejaVuSansMono-Bold.ttf", join(typstPackage, "fonts", "DejaVuSansMono-Bold.ttf")],
        ["LibertinusSerif-Regular.otf", join(typstPackage, "fonts", "LibertinusSerif-Regular.otf")],
        ["LibertinusSerif-Bold.otf", join(typstPackage, "fonts", "LibertinusSerif-Bold.otf")],
        ["LibertinusSerif-Italic.otf", join(typstPackage, "fonts", "LibertinusSerif-Italic.otf")],
        ["LibertinusSerif-BoldItalic.otf", join(typstPackage, "fonts", "LibertinusSerif-BoldItalic.otf")],
    ];
    for (const [name, source] of fontSources) {
        await copy(source, join(root, "public", "fonts", name));
    }

    const notoInAssets = join(root, "assets", "fonts", "NotoSansSC-VF.ttf");
    if (!existsSync(notoInAssets)) {
        const systemCandidates = [
            "C:/Windows/Fonts/NotoSansSC-VF.ttf",
            "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
            "/System/Library/Fonts/NotoSansSC-VF.ttf",
        ];
        const candidate = systemCandidates.find((item) => existsSync(item));
        if (candidate) {
            await copy(candidate, notoInAssets);
            console.log(`[typst] 已从系统字体复制中文字体：${candidate}`);
        } else {
            const url = "https://raw.githubusercontent.com/notofonts/noto-cjk/main/Sans/Variable/OTF/Subset/NotoSansSC-VF.otf";
            console.log(`[typst] 未找到系统中文字体，正在下载 Noto Sans SC…`);
            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`下载中文字体失败（HTTP ${response.status}）。请手动放置 assets/fonts/NotoSansSC-VF.ttf。`);
            }
            await writeFile(notoInAssets, Buffer.from(await response.arrayBuffer()));
        }
    }
    await copy(notoInAssets, join(root, "public", "fonts", "NotoSansSC-VF.ttf"));

    const notoLicense = join(root, "assets", "fonts", "LICENSE-NotoSansSC.txt");
    if (existsSync(notoLicense)) {
        await copy(notoLicense, join(root, "public", "licenses", "NotoSansSC.txt"));
    }

    for (const file of ["plugin.json", "icon.png", "preview.png", "README.md", "README.zh-CN.md", "LICENSE", "CHANGELOG.md"]) {
        const source = join(root, file);
        if (existsSync(source)) {
            await copy(source, join(root, "public", file));
        }
    }
    const screenshots = join(root, "screenshots");
    if (existsSync(screenshots)) {
        for (const file of await readdir(screenshots)) {
            await copy(join(screenshots, file), join(root, "public", "screenshots", file));
        }
    }

    // The sync is intentionally quiet apart from the large assets; Vite prints its own output.
    const wasmSize = (await stat(join(root, "public", "vendor", "typst_wasm_bg.wasm"))).size;
    const fontFiles = await readdir(join(root, "public", "fonts"));
    let fontSize = 0;
    for (const file of fontFiles) {
        const info = await stat(join(root, "public", "fonts", file));
        if (info.isFile()) {
            fontSize += info.size;
        }
    }
    console.log(`[typst] wasm ${formatSize(wasmSize)} + fonts ${formatSize(fontSize)}`);
}

await main();
