import * as ExcelJS from "exceljs";
import type { Row, Worksheet } from "exceljs";
import type { ExportPhaseScope, ScopeDocument } from "../types/scope";
import { getExportPhaseScopeFilenameSuffix, matchesExportPhaseScope, PHASE_META, PHASE_ORDER } from "./phases";

const Workbook = (ExcelJS as typeof ExcelJS & { default?: typeof ExcelJS }).default?.Workbook ?? ExcelJS.Workbook;
const detailName = "需求清单明细";
const yes = "是";
const no = "否";
type ExportOptions = { onlyIncluded?: boolean; phaseScope?: ExportPhaseScope };
type Count = { total: number; included: number };

function styleRow(sheet: Worksheet, row: Row, header = false) {
  const bg = header ? "FF1C1917" : row.number % 2 === 0 ? "FFFAF7F2" : "FFFFFFFF";
  const border = { style: "hair" as const, color: { argb: "FFE4DDD1" } };
  let lines = 1;
  for (let index = 1; index <= sheet.columns.length; index += 1) {
    const cell = row.getCell(index);
    const width = Math.max(1, (sheet.getColumn(index).width ?? 12) - 2);
    if (typeof cell.value === "string") {
      const wrapped = cell.value.split(/\r?\n/).reduce((sum, line) => {
        const length = Array.from(line).reduce((count, char) => count + (char > "\xff" ? 2 : 1), 0);
        return sum + Math.max(1, Math.ceil(length / width));
      }, 0);
      lines = Math.max(lines, wrapped);
    }
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
    cell.font = { size: 10, bold: header, color: { argb: header ? "FFFFFFFF" : "FF1C1917" } };
    cell.alignment = { vertical: "middle", horizontal: header ? "center" : undefined, wrapText: true };
    cell.border = { top: border, bottom: border, left: border, right: border };
  }
  row.height = Math.min(409, Math.max(header ? 26 : 22, 15 * lines + 8));
}

export async function buildClientWorkbookBuffer(doc: ScopeDocument, opts?: ExportOptions): Promise<Uint8Array> {
  const workbook = new Workbook();
  workbook.calcProperties.fullCalcOnLoad = true;
  const detail = workbook.addWorksheet(detailName, { views: [{ state: "frozen", ySplit: 1 }] });
  const summary = workbook.addWorksheet("范围统计汇总");
  detail.columns = [8, 15, 12, 16, 29, 30, 12, 62, 62, 36].map((width) => ({ width }));
  summary.columns = [21, 34, 15, 15, 15].map((width) => ({ width }));
  styleRow(detail, detail.addRow([
    "序号", "需求编号", "优先级", "规划期数", "所属模块", "功能名称", "纳入范围",
    "业务功能说明", "验收标准", "客户备注",
  ]), true);

  const priorityCounts = new Map(doc.tiers.map(({ id }) => [id, { total: 0, included: 0 }]));
  const phaseCounts = new Map(PHASE_ORDER.map((id) => [id, { total: 0, included: 0 }]));
  const tiers = new Map(doc.tiers.map((tier) => [tier.id, tier]));
  let sequence = 0;
  for (const module of doc.modules) {
    const tier = tiers.get(module.tierId);
    const priority = priorityCounts.get(module.tierId);
    if (!tier || !priority) throw new Error("需求模块缺少优先级定义：" + module.code);
    for (const item of module.items) {
      if (!matchesExportPhaseScope(item.phase, opts?.phaseScope, opts?.onlyIncluded)) continue;
      const phase = phaseCounts.get(item.phase);
      if (!phase) throw new Error("需求的规划期数无效：" + item.code);
      sequence += 1;
      for (const count of [priority, phase]) {
        count.total += 1;
        count.included += Number(item.included);
      }
      styleRow(detail, detail.addRow([
        sequence, item.code, tier.id.toUpperCase(), PHASE_META[item.phase].label, module.title, item.title,
        item.included ? yes : no, item.desc, item.acceptance, item.clientNote,
      ]));
    }
  }
  const last = Math.max(2, detail.rowCount);
  detail.autoFilter = "A1:J" + detail.rowCount;
  const detailRange = (column: string) => "'" + detailName + "'!$" + column + "$2:$" + column + "$" + last;
  const statusRange = detailRange("G");
  const add = (values: ExcelJS.CellValue[], header = false) => styleRow(summary, summary.addRow(values), header);

  add(["项目信息"], true);
  add(["项目名称", doc.project.title]);
  add(["项目说明", doc.project.subtitle]);
  add(["客户名称", doc.project.clientName]);
  add(["版本", doc.project.version]);
  add(["更新日期", doc.project.updatedAt]);
  summary.addRow([]);
  function addBreakdown(
    heading: string,
    column: "C" | "D",
    groups: { label: string; stage?: string; count?: Count }[],
  ) {
    add([heading, column === "C" ? "建议阶段" : "", "清单条数", "纳入条数", "未纳入条数"], true);
    const groupRange = detailRange(column);
    const first = summary.rowCount + 1;
    let totalIncluded = 0;
    for (const { label, stage, count } of groups) {
      const row = summary.rowCount + 1;
      const { total, included } = count ?? { total: 0, included: 0 };
      totalIncluded += included;
      const criterion = groupRange + ",A" + row;
      add([
        label, stage ?? "",
        { formula: "COUNTIF(" + criterion + ")", result: total },
        { formula: 'COUNTIFS(' + criterion + ',' + statusRange + ',"' + yes + '")', result: included },
        { formula: "C" + row + "-D" + row, result: total - included },
      ]);
    }
    const end = summary.rowCount;
    add(["合计", "", ...[sequence, totalIncluded, sequence - totalIncluded].map((result, index) => {
      const totalColumn = ["C", "D", "E"][index];
      return { formula: "SUM(" + totalColumn + first + ":" + totalColumn + end + ")", result };
    })]);
  }

  addBreakdown("按规划期数", "D", PHASE_ORDER.map((id) => ({
    label: PHASE_META[id].label, count: phaseCounts.get(id),
  })));
  summary.addRow([]);
  addBreakdown("按优先级", "C", doc.tiers.map(({ id, stage }) => ({
    label: id.toUpperCase(), stage, count: priorityCounts.get(id),
  })));

  summary.addRow([]);
  add(["签字确认"], true);
  add(["甲方签字", "", "日期", ""]);
  add(["乙方签字", "", "日期", ""]);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

export async function downloadClientXlsx(doc: ScopeDocument, opts?: ExportOptions): Promise<string> {
  const bytes = await buildClientWorkbookBuffer(doc, opts);
  const title = doc.project.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim() || "项目";
  const suffix = getExportPhaseScopeFilenameSuffix(opts?.phaseScope, opts?.onlyIncluded);
  const filename = title + (suffix || "-") + "需求清单.xlsx";
  const blob = new Blob([new Uint8Array(bytes)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return filename;
}
