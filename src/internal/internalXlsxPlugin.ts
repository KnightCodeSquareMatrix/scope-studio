import * as ExcelJS from "exceljs";
import type { Row, Worksheet } from "exceljs";
import overlayData from "../data/reuse-overlay.json";
import { getExportPhaseScopeFilenameSuffix, matchesExportPhaseScope, PHASE_META, PHASE_ORDER } from "../lib/phases";
import type { ExportPhaseScope, ReuseSource, ScopeDocument } from "../types/scope";

export interface InternalItemMeta {
  source: ReuseSource;
  baseRef: string;
  effortDays: number;
  vendorNote: string;
}

export interface ReuseSourceDescriptor {
  id: ReuseSource;
  label: string;
  short: string;
}

interface InternalOverlayData {
  sources: Record<ReuseSource, ReuseSourceDescriptor>;
  items: Record<string, InternalItemMeta>;
}

export interface InternalOverlay extends InternalOverlayData {
  emptyItem: InternalItemMeta;
}

export const initialInternalOverlay: InternalOverlay = {
  ...(overlayData as InternalOverlayData),
  emptyItem: { source: "new", baseRef: "", effortDays: 0, vendorNote: "" },
};

const Workbook = (ExcelJS as typeof ExcelJS & { default?: typeof ExcelJS }).default?.Workbook ?? ExcelJS.Workbook;
const detailName = "内部需求与复用评估";
const yes = "是";
const no = "否";
const pending = "待评估";
type ExportOptions = { onlyIncluded?: boolean; phaseScope?: ExportPhaseScope };
type Evaluation = { priority: string; phase: string; source: string; included: boolean; effort?: number };
const groupColumns = { priority: "C", phase: "D", source: "K" } as const;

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

export async function buildInternalWorkbookBuffer(
  doc: ScopeDocument,
  internalMap: Record<string, InternalItemMeta>,
  overlayMeta: InternalOverlayData,
  opts?: ExportOptions,
): Promise<Uint8Array> {
  const workbook = new Workbook();
  workbook.calcProperties.fullCalcOnLoad = true;
  const detail = workbook.addWorksheet(detailName, { views: [{ state: "frozen", ySplit: 1 }] });
  const summary = workbook.addWorksheet("工期与复用核算");
  detail.columns = [8, 15, 12, 16, 29, 30, 12, 62, 62, 36, 16, 59, 16, 60].map((width) => ({ width }));
  detail.getColumn(13).numFmt = "0.##";
  summary.columns = [24, 16, 16, 19, 20].map((width) => ({ width }));
  summary.getColumn(4).numFmt = "0.##";
  summary.getColumn(5).numFmt = "0.##";
  styleRow(detail, detail.addRow([
    "序号", "需求编号", "优先级", "规划期数", "所属模块", "功能名称", "纳入范围",
    "业务功能说明", "验收标准", "客户备注", "底座来源", "参考底座模块", "预估净人天", "乙方交付备注",
  ]), true);

  const tiers = new Map(doc.tiers.map((tier) => [tier.id, tier]));
  const evaluations: Evaluation[] = [];
  for (const module of doc.modules) {
    const tier = tiers.get(module.tierId);
    if (!tier) throw new Error("需求模块缺少优先级定义：" + module.code);
    for (const item of module.items) {
      if (!matchesExportPhaseScope(item.phase, opts?.phaseScope, opts?.onlyIncluded)) continue;
      const meta = Object.hasOwn(internalMap, item.id) ? internalMap[item.id] : undefined;
      const priority = tier.id.toUpperCase();
      const phase = PHASE_META[item.phase].label;
      const source = meta ? overlayMeta.sources[meta.source].label : pending;
      const effort = meta?.effortDays;
      evaluations.push({ priority, phase, source, effort, included: item.included });
      styleRow(detail, detail.addRow([
        evaluations.length, item.code, priority, phase, module.title, item.title,
        item.included ? yes : no, item.desc, item.acceptance, item.clientNote,
        source, meta?.baseRef ?? "", effort ?? null, meta?.vendorNote ?? "",
      ]));
    }
  }
  detail.autoFilter = "A1:N" + detail.rowCount;
  const last = Math.max(2, detail.rowCount);
  const detailRange = (column: string) => "'" + detailName + "'!$" + column + "$2:$" + column + "$" + last;
  const statusRange = detailRange("G");
  const effortRange = detailRange("M");

  function addBreakdown(heading: string, key: keyof typeof groupColumns, labels: string[]) {
    styleRow(summary, summary.addRow([heading, "清单条数", "纳入条数", "预估净人天", "纳入净人天"]), true);
    const groupRange = detailRange(groupColumns[key]);
    const first = summary.rowCount + 1;
    const totals = [0, 0, 0, 0];
    for (const label of labels) {
      const row = summary.rowCount + 1;
      const criterion = groupRange + ",A" + row;
      const includedCriterion = criterion + ',' + statusRange + ',"' + yes + '"';
      const group = evaluations.filter((entry) => entry[key] === label);
      const included = group.filter((entry) => entry.included);
      const sumEffort = (entries: Evaluation[]) => entries.reduce((sum, entry) => sum + (entry.effort ?? 0), 0);
      const results = [group.length, included.length, sumEffort(group), sumEffort(included)];
      const formulas = [
        "COUNTIF(" + criterion + ")",
        "COUNTIFS(" + includedCriterion + ")",
        "SUMIF(" + criterion + "," + effortRange + ")",
        "SUMIFS(" + effortRange + "," + includedCriterion + ")",
      ];
      const values = results.map((result, index) => {
        totals[index] += result;
        return { result, formula: formulas[index] };
      });
      styleRow(summary, summary.addRow([label, ...values]));
    }
    const end = summary.rowCount;
    const values = totals.map((result, index) => {
      const column = ["B", "C", "D", "E"][index];
      return { result, formula: "SUM(" + column + first + ":" + column + end + ")" };
    });
    styleRow(summary, summary.addRow(["合计", ...values]));
  }

  const pendingIncluded = evaluations.filter((entry) => entry.included && entry.source === pending).length;
  styleRow(summary, summary.addRow(["项目名称", doc.project.title]));
  styleRow(summary, summary.addRow([
    "评估完整度",
    pendingIncluded > 0
      ? `含 ${pendingIncluded} 条已排期未评估需求（按 0 人天暂计，报价未齐）`
      : "已排期需求全部完成评估",
  ]));
  summary.addRow([]);
  addBreakdown("按规划期数", "phase", PHASE_ORDER.map((id) => PHASE_META[id].label));
  summary.addRow([]);
  addBreakdown("按优先级", "priority", doc.tiers.map(({ id }) => id.toUpperCase()));
  summary.addRow([]);
  addBreakdown("按底座来源", "source", [...Object.values(overlayMeta.sources).map(({ label }) => label), pending]);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

export async function downloadInternalXlsx(
  doc: ScopeDocument,
  internalMap: Record<string, InternalItemMeta>,
  overlayMeta: InternalOverlayData,
  opts?: ExportOptions,
): Promise<string> {
  const bytes = await buildInternalWorkbookBuffer(doc, internalMap, overlayMeta, opts);
  const title = doc.project.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim() || "项目";
  const suffix = getExportPhaseScopeFilenameSuffix(opts?.phaseScope, opts?.onlyIncluded);
  const filename = title + (suffix || "-") + "内部复用评估.xlsx";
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
