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
import {decodeSemanticTokens, encodeLspMessage, LspMessageParser, markupText} from "../src/editor/lsp";
import {semanticTokenCss, semanticTokenKey} from "../src/editor/semantic-highlights";
import {escapeTypstText, parseBlockReferences, resolveBlockReferences} from "../src/siyuan/references";
import {createSerialQueue} from "../src/util";

test("LSP frames survive split UTF-8 chunks", () => {
    const parser = new LspMessageParser();
    const frame = encodeLspMessage({jsonrpc: "2.0", id: 1, result: {message: "中文"}});
    const split = frame.length - 2;
    assert.deepEqual(parser.push(frame.subarray(0, split)), []);
    assert.deepEqual(parser.push(frame.subarray(split)), [
        {jsonrpc: "2.0", id: 1, result: {message: "中文"}},
    ]);
});

test("LSP parser reads multiple frames from one chunk", () => {
    const parser = new LspMessageParser();
    const first = encodeLspMessage({jsonrpc: "2.0", id: 1, result: null});
    const second = encodeLspMessage({jsonrpc: "2.0", id: 2, result: {ok: true}});
    const messages = parser.push(new Uint8Array([...first, ...second]));
    assert.equal(messages.length, 2);
    assert.equal(messages[0].id, 1);
    assert.equal(messages[1].id, 2);
});

test("semantic tokens decode relative positions and modifiers", () => {
    const tokens = decodeSemanticTokens(
        [0, 0, 3, 1, 1, 1, 2, 3, 0, 3],
        ["keyword", "function"],
        ["declaration", "definition"],
    );
    assert.deepEqual(tokens, [
        {line: 0, start: 0, length: 3, type: "function", modifiers: ["declaration"]},
        {line: 1, start: 2, length: 3, type: "keyword", modifiers: ["declaration", "definition"]},
    ]);
});

test("markup content is converted to plain documentation text", () => {
    assert.equal(markupText({kind: "markdown", value: "**Typst**"}), "**Typst**");
    assert.equal(markupText(["one", {kind: "plaintext", value: "two"}]), "one\n\ntwo");
});

test("semantic highlight keys are stable and modifier order independent", () => {
    assert.equal(
        semanticTokenKey("function", ["declaration", "definition"]),
        semanticTokenKey("function", ["definition", "declaration"]),
    );
    assert.equal(semanticTokenKey("type/name", ["read-only"]), "type-name--read-only");
});

test("semantic highlight styles cover token types and modifiers", () => {
    assert.match(semanticTokenCss("keyword", []), /color:var\(--b3-theme-error\)/);
    assert.match(semanticTokenCss("comment", []), /font-style:italic/);
    assert.match(semanticTokenCss("error", []), /text-decoration:underline wavy/);
    assert.match(semanticTokenCss("text", ["deprecated"]), /text-decoration:line-through/);
});

test("block references parse ids, anchors and positions", () => {
    const references = parseBlockReferences('前文 ((20260402153329-yantunq "锚文本")) 后文');
    assert.deepEqual(references, [{
        id: "20260402153329-yantunq",
        anchor: "锚文本",
        start: 3,
        end: 35,
        line: 1,
        column: 4,
    }]);
});

test("block references resolve to Typst links without changing the stored source", async () => {
    const source = '参见 ((20260402153329-yantunq "目标块"))。';
    const result = await resolveBlockReferences(source, async () => "不应调用");
    assert.equal(
        result.source,
        '参见 #link("siyuan://blocks/20260402153329-yantunq")[目标块]。',
    );
    assert.equal(source, '参见 ((20260402153329-yantunq "目标块"))。');
    assert.equal(result.diagnostics.length, 0);
});

test("block references use SiYuan text when no anchor is provided", async () => {
    const result = await resolveBlockReferences("((20260402153329-yantunq))", async (id) => {
        assert.equal(id, "20260402153329-yantunq");
        return "目标块文本";
    });
    assert.equal(result.source, '#link("siyuan://blocks/20260402153329-yantunq")[目标块文本]');
});

test("block references warn and keep a placeholder when resolution fails", async () => {
    const result = await resolveBlockReferences("((20260402153329-yantunq))", async () => {
        throw new Error("missing");
    });
    assert.match(result.source, /块引用 20260402153329-yantunq/);
    assert.equal(result.diagnostics.length, 1);
    assert.equal(result.diagnostics[0].severity, "warning");
});

test("Typst reference labels escape markup-sensitive characters", () => {
    assert.equal(escapeTypstText("#a [b] $c$"), "\\#a \\[b\\] \\$c\\$");
});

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
