import {resolve} from "node:path";
import {defineConfig} from "vite";

export default defineConfig({
    resolve: {
        alias: {
            "@": resolve(import.meta.dirname, "src"),
        },
    },
    build: {
        outDir: "dist",
        emptyOutDir: true,
        minify: true,
        sourcemap: false,
        lib: {
            entry: resolve(import.meta.dirname, "src/index.ts"),
            name: "SiYuanTypst",
            fileName: () => "index.js",
            formats: ["cjs"],
            cssFileName: "index",
        },
        rollupOptions: {
            external: ["siyuan", "process"],
            output: {
                entryFileNames: "index.js",
                assetFileNames: (assetInfo) => assetInfo.name ?? "asset",
            },
        },
    },
});
