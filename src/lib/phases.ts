import type {
  ExportPhaseScope,
  MindMapPhaseFilter,
  PhaseId,
  RequirementItem,
  ScopeDocument,
  TablePhaseFilter,
  TierId,
} from "../types/scope";

export const PHASE_ORDER: readonly PhaseId[] = ["phase1", "phase2", "phase3", "none"];

export const PHASE_META = {
  phase1: {
    id: "phase1", label: "一期", shortLabel: "一期", keyHint: "1",
    color: "#A8411E", bgColor: "#FCECE6", borderColor: "#E8A890", tagColor: "volcano",
  },
  phase2: {
    id: "phase2", label: "二期", shortLabel: "二期", keyHint: "2",
    color: "#235749", bgColor: "#E8F2ED", borderColor: "#9FC6B7", tagColor: "green",
  },
  phase3: {
    id: "phase3", label: "三期", shortLabel: "三期", keyHint: "3",
    color: "#6E5840", bgColor: "#F3ECE2", borderColor: "#CEBFA8", tagColor: "gold",
  },
  none: {
    id: "none", label: "暂不做", shortLabel: "暂不做", keyHint: "0",
    color: "#7A736A", bgColor: "#EFECE6", borderColor: "#D8D2C8", tagColor: "default",
  },
} as const;

export const EXPORT_PHASE_SCOPE_OPTIONS: { value: ExportPhaseScope; label: string }[] = [
  { value: "all", label: "全部需求（含暂不做）" },
  { value: "active", label: "已排期需求（一/二/三期）" },
  { value: "phase1", label: "仅一期需求" },
  { value: "phase1_2", label: "一期 + 二期需求" },
  { value: "phase2", label: "仅二期需求" },
  { value: "phase3", label: "仅三期需求" },
];

const filenameSuffixes: Record<ExportPhaseScope, string> = {
  all: "", active: "-已排期", phase1: "-一期", phase1_2: "-一二期", phase2: "-二期", phase3: "-三期",
};

function resolveExportPhaseScope(scope?: ExportPhaseScope, onlyIncluded?: boolean): ExportPhaseScope {
  return scope ?? (onlyIncluded ? "active" : "all");
}

export function getExportPhaseScopeFilenameSuffix(scope?: ExportPhaseScope, onlyIncluded?: boolean): string {
  return filenameSuffixes[resolveExportPhaseScope(scope, onlyIncluded)];
}

export function isPhaseId(value: unknown): value is PhaseId {
  return typeof value === "string" && Object.hasOwn(PHASE_META, value);
}

const defaultPhases: Record<TierId, PhaseId> = { p0: "phase1", p1: "phase2", p2: "phase3" };

export function defaultPhaseForTier(tierId: TierId): PhaseId {
  return defaultPhases[tierId];
}

export function matchesExportPhaseScope(phase: PhaseId, scope?: ExportPhaseScope, onlyIncluded?: boolean): boolean {
  const selection = resolveExportPhaseScope(scope, onlyIncluded);
  switch (selection) {
    case "all": return true;
    case "active": return phase !== "none";
    case "phase1_2": return phase === "phase1" || phase === "phase2";
    default: return phase === selection;
  }
}

export function summarizePhases(doc: ScopeDocument): Record<PhaseId, number> & { total: number; active: number } {
  const counts = { phase1: 0, phase2: 0, phase3: 0, none: 0, total: 0, active: 0 };
  for (const { items } of doc.modules) {
    counts.total += items.length;
    for (const { phase } of items) counts[phase] += 1;
  }
  counts.active = counts.total - counts.none;
  return counts;
}

export function matchesPhaseFilter(phase: PhaseId, filter: TablePhaseFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "phase1_2":
      return phase === "phase1" || phase === "phase2";
    case "phase1_2_3":
      return phase === "phase1" || phase === "phase2" || phase === "phase3";
    default:
      return phase === filter;
  }
}

const FOCUS_FILTER_LABEL: Record<Exclude<MindMapPhaseFilter, "phase1_2_3">, string> = {
  phase1: "一期",
  phase1_2: "一二期",
  none: "暂不做",
};

export function formatModulePhaseSummary(
  items: RequirementItem[],
  focusFilter?: MindMapPhaseFilter,
): string {
  if (focusFilter && focusFilter !== "phase1_2_3") {
    const matched = items.filter((item) => matchesPhaseFilter(item.phase, focusFilter)).length;
    return `${FOCUS_FILTER_LABEL[focusFilter]} · ${matched}/${items.length}条`;
  }
  const counts = { phase1: 0, phase2: 0, phase3: 0, none: 0 };
  for (const { phase } of items) counts[phase] += 1;
  return PHASE_ORDER.filter((phase) => phase !== "none" && counts[phase] > 0)
    .map((phase) => `${PHASE_META[phase].label} · ${counts[phase]}条需求`)
    .join(" / ");
}
