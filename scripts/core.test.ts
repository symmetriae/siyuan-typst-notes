import assert from "node:assert/strict";
import test from "node:test";
import {CUSTOM_BLOCK_INFO, LEGACY_CUSTOM_BLOCK_INFO} from "../src/constants";
import {
    buildCustomBlockMarkdown,
    directoryPathFromDocPath,
    directoryPathFromEntryPath,
    docPathForTitle,
    isTypstCustomBlockMarkdown,
    normalizeDirectoryPath,
    parentIdFromDirectoryPath,
    parseCustomBlockKramdown,
    validateSource,
} from "../src/siyuan/markdown";
import {createSerialQueue} from "../src/util";

test("custom block markdown round-trips Typst source", () => {
    const source = "= 标题\n\n中文 *粗体* 与 $a^2 + b^2 = c^2$。";
    const markdown = buildCustomBlockMarkdown(source);

    assert.equal(markdown, `;;;${CUSTOM_BLOCK_INFO}\n${source}\n;;;`);
    assert.equal(parseCustomBlockKramdown(`${markdown}\n{: id="20260101000000-abcdefg"}`), source);
});

test("Typst block detection accepts only the current block info", () => {
    assert.equal(isTypstCustomBlockMarkdown(`;;;${CUSTOM_BLOCK_INFO}\n= 标题\n;;;`), true);
    assert.equal(isTypstCustomBlockMarkdown(`;;;${CUSTOM_BLOCK_INFO}\r\n= 标题\r\n;;;`), true);
    assert.equal(isTypstCustomBlockMarkdown(`;;;${LEGACY_CUSTOM_BLOCK_INFO}\n= 标题\n;;;`), false);
    assert.equal(isTypstCustomBlockMarkdown(";;;other-plugin/typst\n= 标题\n;;;"), false);
    assert.equal(isTypstCustomBlockMarkdown(`;;;${CUSTOM_BLOCK_INFO}-other\n= 标题\n;;;`), false);
});

test("directory paths normalize root, nested and Windows separators", () => {
    assert.equal(normalizeDirectoryPath(""), "/");
    assert.equal(normalizeDirectoryPath("/"), "/");
    assert.equal(normalizeDirectoryPath("\\论文\\第一章\\"), "/论文/第一章");
    assert.equal(normalizeDirectoryPath("/论文//第一章///"), "/论文/第一章");
});

test("document paths map to their containing directory", () => {
    assert.equal(directoryPathFromDocPath("/20261209143238-u6qo9b5.sy"), "/");
    assert.equal(directoryPathFromDocPath("/论文/第一章/20261209143238-u6qo9b5.sy"), "/论文/第一章");
    assert.equal(directoryPathFromDocPath("\\论文\\第一章\\20261209143238-u6qo9b5.sy"), "/论文/第一章");
});

test("file tree entries map to their own directory path", () => {
    assert.equal(directoryPathFromEntryPath("/20261209143238-u6qo9b5.sy"), "/20261209143238-u6qo9b5");
    assert.equal(directoryPathFromEntryPath("/论文/第一章/20261209143238-u6qo9b5.sy"), "/论文/第一章/20261209143238-u6qo9b5");
});

test("directory paths resolve to SiYuan parent IDs", () => {
    assert.equal(parentIdFromDirectoryPath("/"), null);
    assert.equal(parentIdFromDirectoryPath("/20260402153329-yantunq"), "20260402153329-yantunq");
    assert.equal(parentIdFromDirectoryPath("/论文/第一章/"), "第一章");
});

test("document creation paths include the selected directory", () => {
    assert.equal(docPathForTitle("线性代数"), "/线性代数");
    assert.equal(docPathForTitle("线性代数", "/"), "/线性代数");
    assert.equal(docPathForTitle("线性代数", "/论文/第一章/"), "/论文/第一章/线性代数");
    assert.equal(docPathForTitle("A/B: C", "/论文"), "/论文/A B C");
});

test("source validation rejects a standalone custom-block terminator", () => {
    assert.equal(validateSource("= 标题\n正文"), null);
    assert.match(validateSource("= 标题\n;;;\n正文") || "", /第 2 行/);
});

test("serial queue waits for earlier saves before flushing", async () => {
    const queue = createSerialQueue();
    const events: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
        releaseFirst = resolve;
    });

    const first = queue.run(async () => {
        events.push("first:start");
        await firstGate;
        events.push("first:end");
        return true;
    });
    const second = queue.run(async () => {
        events.push("second");
        return true;
    });

    await Promise.resolve();
    assert.deepEqual(events, ["first:start"]);
    releaseFirst();
    assert.equal(await first, true);
    assert.equal(await second, true);
    await queue.flush();
    assert.deepEqual(events, ["first:start", "first:end", "second"]);
});

test("queued saves observe the latest source when they start", async () => {
    const queue = createSerialQueue();
    const saved: string[] = [];
    let source = "first";
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
        releaseFirst = resolve;
    });

    const first = queue.run(async () => {
        const value = source;
        await firstGate;
        saved.push(value);
    });
    await Promise.resolve();
    source = "second";
    const second = queue.run(async () => {
        saved.push(source);
    });

    releaseFirst();
    await Promise.all([first, second]);
    assert.deepEqual(saved, ["first", "second"]);
});
