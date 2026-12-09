import type { ReactNode } from "react";

export type TierId = "p0" | "p1" | "p2";
export type PhaseId = "phase1" | "phase2" | "phase3" | "none";
export type MindMapPhaseFilter = "phase1" | "phase1_2" | "phase1_2_3" | "none";
export type TablePhaseFilter = "all" | MindMapPhaseFilter | "phase2" | "phase3";
export type ExportPhaseScope = "all" | "active" | "phase1" | "phase1_2" | "phase2" | "phase3";

export interface RequirementItem {
  id: string;
  code: string;
  title: string;
  phase: PhaseId;
  included: boolean;
  desc: string;
  acceptance: string;
  clientNote: string;
}

export interface RequirementModule {
  id: string;
  tierId: TierId;
  code: string;
  title: string;
  desc: string;
  items: RequirementItem[];
}

export interface RequirementTier {
  id: TierId;
  code: string;
  name: string;
  stage: string;
  desc: string;
}

export interface ScopeProjectInfo {
  title: string;
  subtitle: string;
  version: string;
  clientName: string;
  updatedAt: string;
}

export interface ScopeDocument {
  schemaVersion: string;
  project: ScopeProjectInfo;
  tiers: RequirementTier[];
  modules: RequirementModule[];
}

export type ReuseSource = "reuse" | "adapt" | "new";

export type { InternalItemMeta, InternalOverlay, ReuseSourceDescriptor } from "../internal/internalXlsxPlugin";

export interface ScopeFilterState {
  tier: "all" | TierId;
  phase: TablePhaseFilter;
  search: string;
  source: "all" | ReuseSource;
}

export interface MindMapTagMeta {
  text: string;
  color: string;
  bgColor?: string;
}

export interface InternalPlugin {
  modeBadgeLabel?: string;
  getNodeTags?: (item: RequirementItem) => MindMapTagMeta[];
  renderHeaderStats?: (doc: ScopeDocument) => ReactNode;
  renderSummaryCard?: (doc: ScopeDocument) => ReactNode;
  renderSourceFilter?: (
    value: "all" | ReuseSource,
    onChange: (next: "all" | ReuseSource) => void,
  ) => ReactNode;
  renderDrawerSection?: (item: RequirementItem) => ReactNode;
  renderTableCell?: (item: RequirementItem) => ReactNode;
  exportXlsx?: (
    doc: ScopeDocument,
    opts?: { phaseScope?: ExportPhaseScope; onlyIncluded?: boolean },
  ) => Promise<string | void> | string | void;
}
