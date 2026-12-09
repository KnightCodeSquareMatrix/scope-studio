import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("vite"))("esbuild");
const JSZip = createRequire(require.resolve("exceljs"))("jszip");
const sensitive = /reuse-overlay|packages\/auth-core|packages\/rbac|直接复用|改造底座|净人天|vendorNote|effortDays|baseRef/i;

function assertPublic(text, location) {
  const decoded = text.replace(/\\u(?:\{([\da-f]{1,6})\}|([\da-f]{4}))/gi, (match, extended, short) => {
    const code = Number.parseInt(extended ?? short, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
  assert.ok(!sensitive.test(text) && !sensitive.test(decoded), location + " 包含内部敏感词");
}

async function scanClientAssets(directory) {
  let files = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files += await scanClientAssets(filename);
    } else if (/\.(html|js|css)$/i.test(entry.name)) {
      assertPublic(await readFile(filename, "utf8"), path.relative(root, filename));
      files += 1;
    }
  }
  return files;
}

async function verifyBuilds() {
  for (const name of ["dist-client", "dist-internal"]) {
    const entry = path.join(root, name, "index.html");
    const file = await stat(entry).catch((error) => {
      if (error.code === "ENOENT") throw new Error("缺少 " + name + "/index.html，请先运行 npm run build");
      throw error;
    });
    assert.ok(file.isFile(), name + "/index.html 不是文件");
  }
  const files = await scanClientAssets(path.join(root, "dist-client"));
  console.log("[build] client/internal index.html present, " + files + " public assets scanned");
}

async function importTypeScript(entry) {
  const { outputFiles } = await build({
    absWorkingDir: root,
    entryPoints: [entry],
    bundle: true,
    write: false,
    packages: "external",
    platform: "node",
    format: "cjs",
  });
  const module = { exports: {} };
  new Function("module", "exports", "require", outputFiles[0].text)(module, module.exports, require);
  return module.exports;
}

async function loadWorkbook(bytes, names, expectedRows, expectedColumns) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), names);
  const [detail, summary] = workbook.worksheets;
  assert.equal(detail.rowCount, expectedRows, detail.name + " 行数");
  assert.equal(detail.columnCount, expectedColumns, detail.name + " 列数");
  assert.equal(detail.getCell("D1").value, "规划期数");
  assert.equal(detail.getCell("G1").value, "纳入范围");
  assert.equal(detail.views[0]?.state, "frozen", detail.name + " 冻结首行");
  assert.equal(detail.views[0]?.ySplit, 1, detail.name + " 冻结行数");
  assert.ok(detail.autoFilter, detail.name + " 自动筛选");
  const formulas = [];
  summary.eachRow((row) => {
    row.eachCell((cell) => {
      if (cell.type === ExcelJS.ValueType.Formula) formulas.push(cell.formula);
    });
  });
  assert.ok(formulas.some((formula) => /^SUM\(/.test(formula)), summary.name + " 缺少 SUM 公式");
  return { detail, summary, formulas };
}

async function verifyPublicWorkbook(bytes) {
  const archive = await JSZip.loadAsync(bytes);
  for (const entry of Object.values(archive.files)) {
    if (!entry.dir) assertPublic(await entry.async("string"), "客户工作簿 " + entry.name);
  }
}

const phaseLabels = { phase1: "一期", phase2: "二期", phase3: "三期", none: "暂不做" };

function assertBreakdown(book, heading, groupColumn, labels, internal = false) {
  const { detail, summary } = book;
  const header = summary.getColumn(1).values.indexOf(heading);
  assert.ok(header > 0, summary.name + " 缺少 " + heading);
  const range = (column) => "'" + detail.name + "'!$" + column + "$2:$" + column + "$" + Math.max(2, detail.rowCount);
  const summaryColumns = internal ? ["B", "C", "D", "E"] : ["C", "D", "E"];
  const totals = summaryColumns.map(() => 0);
  const counts = [];

  for (const [index, label] of labels.entries()) {
    const row = header + index + 1;
    assert.equal(summary.getCell("A" + row).value, label);
    const criterion = range(groupColumn) + ",A" + row;
    const includedCriterion = criterion + "," + range("G") + ',"是"';
    const results = summaryColumns.map(() => 0);
    detail.eachRow((entry, line) => {
      if (line === 1 || entry.getCell(groupColumn).value !== label) return;
      const included = entry.getCell("G").value === "是";
      results[0] += 1;
      results[1] += Number(included);
      if (internal) {
        const effort = entry.getCell("M").value ?? 0;
        results[2] += effort;
        if (included) results[3] += effort;
      } else {
        results[2] += Number(!included);
      }
    });
    const formulas = [
      "COUNTIF(" + criterion + ")",
      "COUNTIFS(" + includedCriterion + ")",
      ...(internal
        ? ["SUMIF(" + criterion + "," + range("M") + ")", "SUMIFS(" + range("M") + "," + includedCriterion + ")"]
        : ["C" + row + "-D" + row]),
    ];
    for (const [index, column] of summaryColumns.entries()) {
      const cell = summary.getCell(column + row);
      assert.equal(cell.formula, formulas[index], cell.address);
      assert.ok(Math.abs(cell.result - results[index]) < 1e-9, cell.address + " 缓存结果");
      totals[index] += results[index];
    }
    counts.push(results[0]);
  }

  const total = header + labels.length + 1;
  assert.equal(summary.getCell("A" + total).value, "合计");
  for (const [index, column] of summaryColumns.entries()) {
    const cell = summary.getCell(column + total);
    assert.equal(cell.formula, "SUM(" + column + (header + 1) + ":" + column + (total - 1) + ")");
    assert.ok(Math.abs(cell.result - totals[index]) < 1e-9, cell.address + " 缓存合计");
  }
  assert.equal(totals[0], detail.rowCount - 1);
  return { counts, totals };
}

function assertDetails({ detail }, items) {
  assert.deepEqual(detail.getColumn(2).values.slice(2), items.map(({ code }) => code));
  assert.deepEqual(detail.getColumn(4).values.slice(2), items.map(({ phase }) => phaseLabels[phase]));
  assert.deepEqual(detail.getColumn(7).values.slice(2), items.map(({ included }) => included ? "是" : "否"));
}

async function verifyWorkbooks() {
  const [client, internal, doc, overlay] = await Promise.all([
    importTypeScript("src/lib/xlsx.ts"),
    importTypeScript("src/internal/internalXlsxPlugin.ts"),
    readFile(path.join(root, "src/data/requirements.json"), "utf8").then(JSON.parse),
    readFile(path.join(root, "src/data/reuse-overlay.json"), "utf8").then(JSON.parse),
  ]);
  const items = doc.modules.flatMap((module) => module.items);
  assert.ok(items.length > 0, "需求清单不能为空");
  assert.ok(items.every(({ included, phase }) => included === (phase !== "none")), "纳入范围与规划期数不一致");
  const firstPhase = items.filter(({ phase }) => phase === "phase1");
  assert.ok(firstPhase.length > 0, "需求清单至少应有一条一期需求");
  const phaseKeys = Object.keys(phaseLabels);
  const phases = Object.values(phaseLabels);
  const countPhases = (entries) => phaseKeys.map((key) => entries.filter(({ phase }) => phase === key).length);
  const expectedPhaseCounts = countPhases(items);
  const includedItems = items.filter(({ included }) => included === true);
  const expectedIncludedCount = includedItems.length;
  const expectedNotIncludedCount = items.length - expectedIncludedCount;
  const sumEffort = (entries) => entries.reduce((sum, { id }) => sum + overlay.items[id].effortDays, 0);
  const expectedTotalEffort = sumEffort(items);
  const expectedIncludedEffort = sumEffort(includedItems);
  const priorities = doc.tiers.map(({ id }) => id.toUpperCase());
  const sources = [...Object.values(overlay.sources).map(({ label }) => label), "待评估"];
  const clientNames = ["需求清单明细", "范围统计汇总"];
  const internalNames = ["内部需求与复用评估", "工期与复用核算"];
  const [clientBytes, internalBytes] = await Promise.all([
    client.buildClientWorkbookBuffer(doc),
    internal.buildInternalWorkbookBuffer(doc, overlay.items, overlay),
  ]);
  const [publicBook, internalBook] = await Promise.all([
    loadWorkbook(clientBytes, clientNames, items.length + 1, 10),
    loadWorkbook(internalBytes, internalNames, items.length + 1, 14),
    verifyPublicWorkbook(clientBytes),
  ]);
  assertDetails(publicBook, items);
  assertDetails(internalBook, items);
  for (const [book, expected] of [[publicBook, 2], [internalBook, 3]]) {
    assert.equal(book.summary.getColumn(1).values.filter((value) => value === "合计").length, expected);
  }
  const publicPhases = assertBreakdown(publicBook, "按规划期数", "D", phases);
  const expectedPublicTotals = [items.length, expectedIncludedCount, expectedNotIncludedCount];
  assert.deepEqual(publicPhases.counts, expectedPhaseCounts);
  assert.deepEqual(publicPhases.totals, expectedPublicTotals);
  assert.deepEqual(assertBreakdown(publicBook, "按优先级", "C", priorities).totals, expectedPublicTotals);
  items.forEach(({ id }, index) => {
    const value = internalBook.detail.getCell("M" + (index + 2)).value;
    assert.equal(typeof value, "number", "内部明细预估净人天应为数值");
    assert.equal(value, overlay.items[id].effortDays);
  });
  const internalPhases = assertBreakdown(internalBook, "按规划期数", "D", phases, true);
  assert.deepEqual(internalPhases.counts, expectedPhaseCounts);
  const internalPriority = assertBreakdown(internalBook, "按优先级", "C", priorities, true);
  const internalSource = assertBreakdown(internalBook, "按底座来源", "K", sources, true);
  for (const { totals } of [internalPhases, internalPriority, internalSource]) {
    assert.deepEqual(totals.slice(0, 2), [items.length, expectedIncludedCount]);
    assert.ok(Math.abs(totals[2] - expectedTotalEffort) < 1e-9, "内部汇总的预估净人天不一致");
    assert.ok(Math.abs(totals[3] - expectedIncludedEffort) < 1e-9, "内部汇总的纳入净人天不一致");
  }
  console.log("[xlsx] phase counts " + expectedPhaseCounts.join("/") + ", client 2 and internal 3 breakdowns");
  console.log("[xlsx] client " + publicBook.detail.rowCount + " rows, " + publicBook.formulas.length
    + " formulas, no sensitive terms");
  console.log("[xlsx] internal " + internalBook.detail.rowCount + " rows, " + internalBook.formulas.length
    + " formulas, " + expectedTotalEffort + " estimated person-days");

  async function verifyFiltered(sourceDoc, opts, expectedItems, expectedCounts) {
    const [clientBytes, internalBytes] = await Promise.all([
      client.buildClientWorkbookBuffer(sourceDoc, opts),
      internal.buildInternalWorkbookBuffer(sourceDoc, overlay.items, overlay, opts),
    ]);
    const [publicBook, internalBook] = await Promise.all([
      loadWorkbook(clientBytes, clientNames, expectedItems.length + 1, 10),
      loadWorkbook(internalBytes, internalNames, expectedItems.length + 1, 14),
      verifyPublicWorkbook(clientBytes),
    ]);
    assertDetails(publicBook, expectedItems);
    assertDetails(internalBook, expectedItems);
    assert.deepEqual(assertBreakdown(publicBook, "按规划期数", "D", phases).counts, expectedCounts);
    assert.deepEqual(assertBreakdown(internalBook, "按规划期数", "D", phases, true).counts, expectedCounts);
  }

  await verifyFiltered(doc, { phaseScope: "phase1" }, firstPhase, [firstPhase.length, 0, 0, 0]);
  console.log("[xlsx] phase1 " + firstPhase.length + " detail items in each workbook");

  const changedDoc = structuredClone(doc);
  const changedItems = changedDoc.modules.flatMap((module) => module.items);
  const firstItem = changedItems.find(({ phase }) => phase === "phase1");
  Object.assign(firstItem, { phase: "none", included: false });
  const activeItems = changedItems.filter(({ phase }) => phase !== "none");
  const countsAll = countPhases(changedItems);
  const countsActive = countPhases(activeItems);
  await verifyFiltered(changedDoc, { onlyIncluded: true }, activeItems, countsActive);
  await verifyFiltered(changedDoc, { phaseScope: "all", onlyIncluded: true }, changedItems, countsAll);
  console.log("[xlsx] onlyIncluded " + activeItems.length + " detail items, explicit all " + changedItems.length + " in each workbook");
}

const args = process.argv.slice(2);
assert.ok(args.length === 0 || (args.length === 1 && args[0] === "--xlsx-only"), "用法：npm run verify [-- --xlsx-only]");
if (args.length === 0) await verifyBuilds();
await verifyWorkbooks();
