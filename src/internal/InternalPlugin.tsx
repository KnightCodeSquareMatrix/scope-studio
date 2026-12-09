import { useEffect, useRef, useState } from "react";
import { LockOutlined } from "@ant-design/icons";
import { Card, Input, InputNumber, Progress, Select, Space, Tag, Tooltip, Typography } from "antd";
import { PHASE_META } from "../lib/phases";
import type {
  ExportPhaseScope,
  InternalItemMeta,
  InternalOverlay,
  InternalPlugin,
  MindMapTagMeta,
  PhaseId,
  RequirementItem,
  ReuseSource,
  ScopeDocument,
} from "../types/scope";
import { downloadInternalXlsx } from "./internalXlsxPlugin";

export interface InternalPluginContext {
  doc: ScopeDocument;
  internalMap: Record<string, InternalItemMeta>;
  overlay: InternalOverlay;
  updateInternalMeta: (itemId: string, patch: Partial<InternalItemMeta>) => void;
  exportPhaseScope: ExportPhaseScope;
}

const SOURCE_STYLE: Record<ReuseSource, { color: string; bgColor: string; tagColor: string }> = {
  reuse: { color: "#235749", bgColor: "#E8F2ED", tagColor: "green" },
  adapt: { color: "#85521F", bgColor: "#F9EFE2", tagColor: "gold" },
  new: { color: "#A8411E", bgColor: "#FCECE6", tagColor: "volcano" },
};

function formatDays(days: number): string {
  return Number.isInteger(days) ? String(days) : String(Number(days.toFixed(2)));
}

function summarizeInternal(
  doc: ScopeDocument,
  getMeta: (itemId: string) => InternalItemMeta | undefined,
) {
  let reuseCount = 0;
  let adaptCount = 0;
  let newCount = 0;
  let pendingCount = 0;
  let totalDays = 0;
  let includedTotal = 0;
  const phaseCounts: Record<PhaseId, number> = { phase1: 0, phase2: 0, phase3: 0, none: 0 };
  const phaseDays: Record<PhaseId, number> = { phase1: 0, phase2: 0, phase3: 0, none: 0 };

  for (const mod of doc.modules) {
    for (const item of mod.items) {
      const meta = getMeta(item.id);
      phaseCounts[item.phase] += 1;
      if (meta) phaseDays[item.phase] += meta.effortDays;
      if (item.phase === "none") continue;
      includedTotal += 1;
      if (!meta) {
        pendingCount += 1;
        continue;
      }
      totalDays += meta.effortDays;
      if (meta.source === "reuse") reuseCount += 1;
      else if (meta.source === "adapt") adaptCount += 1;
      else newCount += 1;
    }
  }

  const reuseRatio =
    includedTotal > 0 ? Math.round(((reuseCount + adaptCount) / includedTotal) * 100) : 0;

  return {
    reuseCount,
    adaptCount,
    newCount,
    pendingCount,
    totalDays,
    includedTotal,
    reuseRatio,
    phase1Count: phaseCounts.phase1,
    phase2Count: phaseCounts.phase2,
    phase3Count: phaseCounts.phase3,
    noneCount: phaseCounts.none,
    phase1Days: phaseDays.phase1,
    phase2Days: phaseDays.phase2,
    phase3Days: phaseDays.phase3,
    noneDays: phaseDays.none,
  };
}

function InternalDrawerSection({
  item,
  meta,
  isPending,
  overlay,
  onUpdate,
}: {
  item: RequirementItem;
  meta: InternalItemMeta;
  isPending: boolean;
  overlay: InternalOverlay;
  onUpdate: (patch: Partial<InternalItemMeta>) => void;
}) {
  const [baseRef, setBaseRef] = useState(meta.baseRef);
  const [daysValue, setDaysValue] = useState<number | null>(meta.effortDays);
  const [vendorNote, setVendorNote] = useState(meta.vendorNote);
  const committedRef = useRef(meta);

  useEffect(() => {
    committedRef.current = meta;
    setBaseRef(meta.baseRef);
    setDaysValue(meta.effortDays);
    setVendorNote(meta.vendorNote);
  }, [item.id, meta]);

  const commitDays = () => {
    const next = typeof daysValue === "number" && Number.isFinite(daysValue) && daysValue >= 0
      ? Number(daysValue.toFixed(2))
      : 0;
    setDaysValue(next);
    if (next !== committedRef.current.effortDays) {
      onUpdate({ effortDays: next });
    }
  };

  return (
    <Card
      size="small"
      variant="outlined"
      styles={{ body: { padding: "10px 12px" } }}
      style={{ backgroundColor: "#FAF7F2", borderColor: "#DFD5C5" }}
      title={
        <Space size={6}>
          <LockOutlined style={{ color: "#C85A32" }} />
          <span style={{ fontWeight: 600 }}>内部复用与人天评估</span>
        </Space>
      }
      extra={
        isPending ? (
          <Tag color="volcano" variant="filled" style={{ marginInlineEnd: 0 }}>
            待补充评估
          </Tag>
        ) : null
      }
    >
      <Space orientation="vertical" size={8} style={{ width: "100%" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 128px", gap: 10 }}>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 2 }}>
              底座来源
            </Typography.Text>
            <Select
              value={meta.source}
              style={{ width: "100%" }}
              onChange={(next) => onUpdate({ source: next as ReuseSource })}
              options={Object.values(overlay.sources).map((src) => ({
                value: src.id,
                label: src.label,
              }))}
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 2 }}>
              预估净人天
            </Typography.Text>
            <InputNumber
              min={0}
              step={0.5}
              precision={2}
              suffix="d"
              style={{ width: "100%" }}
              value={daysValue}
              onChange={(val) => setDaysValue(typeof val === "number" ? val : null)}
              onBlur={commitDays}
              onPressEnter={commitDays}
            />
          </div>
        </div>

        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 2 }}>
            参考底座路径
          </Typography.Text>
          <Input.TextArea
            rows={2}
            value={baseRef}
            onChange={(e) => setBaseRef(e.target.value)}
            onBlur={() => {
              if (baseRef !== committedRef.current.baseRef) onUpdate({ baseRef });
            }}
            placeholder="填写参考模块或文件路径，纯新增可填 无"
            style={{ fontSize: 12 }}
          />
        </div>

        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 2 }}>
            乙方交付备注
          </Typography.Text>
          <Input.TextArea
            rows={2}
            value={vendorNote}
            onChange={(e) => setVendorNote(e.target.value)}
            onBlur={() => {
              if (vendorNote !== committedRef.current.vendorNote) onUpdate({ vendorNote });
            }}
            placeholder="记录改造风险、前置外部依赖与报价口径..."
          />
        </div>
      </Space>
    </Card>
  );
}

export function createInternalPlugin({
  internalMap,
  overlay,
  updateInternalMeta,
  exportPhaseScope,
}: InternalPluginContext): InternalPlugin {
  const getMeta = (itemId: string): InternalItemMeta | undefined =>
    Object.hasOwn(internalMap, itemId) ? internalMap[itemId] : undefined;

  return {
    modeBadgeLabel: "内部评估版",

    getNodeTags: (item: RequirementItem): MindMapTagMeta[] => {
      const meta = getMeta(item.id);
      if (!meta) {
        return [{ text: "待评估", color: "#696259", bgColor: "#EFE8DC" }];
      }
      const desc = overlay.sources[meta.source];
      const style = SOURCE_STYLE[meta.source];
      return [
        {
          text: `${desc.short} ${formatDays(meta.effortDays)}d`,
          color: style.color,
          bgColor: style.bgColor,
        },
      ];
    },

    renderHeaderStats: (currentDoc: ScopeDocument) => {
      const s = summarizeInternal(currentDoc, getMeta);
      const tip = `已排期 ${s.includedTotal} 项 · 总净人天 ${formatDays(s.totalDays)}d · 复用率 ${s.reuseRatio}%（直接复用 ${s.reuseCount} · 改造底座 ${s.adaptCount} · 净新增 ${s.newCount}${s.pendingCount > 0 ? ` · 待评估 ${s.pendingCount}` : ""}）${s.noneCount > 0 ? `；暂不做 ${s.noneCount} 项（${formatDays(s.noneDays)}d）` : ""}`;
      return (
        <Tooltip title={tip}>
          <Tag
            variant="filled"
            className="font-mono-num"
            style={{
              marginInlineEnd: 0,
              color: "#A8411E",
              backgroundColor: "#FCECE6",
              borderColor: "#F2C6B6",
              fontWeight: 500,
              cursor: "default",
            }}
          >
            一期 {formatDays(s.phase1Days)}d · 二期 {formatDays(s.phase2Days)}d · 三期 {formatDays(s.phase3Days)}d
          </Tag>
        </Tooltip>
      );
    },

    renderSummaryCard: (currentDoc: ScopeDocument) => {
      const s = summarizeInternal(currentDoc, getMeta);
      const phaseEntries = [
        { phase: "phase1" as const, days: s.phase1Days },
        { phase: "phase2" as const, days: s.phase2Days },
        { phase: "phase3" as const, days: s.phase3Days },
      ];
      return (
        <Card
          size="small"
          variant="outlined"
          style={{ height: "100%", backgroundColor: "#FDFBF7", borderColor: "#E6D6C7" }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <Space size={6}>
              <LockOutlined style={{ color: "#C85A32", fontSize: 13 }} />
              <Typography.Text strong style={{ fontSize: 13 }}>
                内部复用与人天
              </Typography.Text>
            </Space>
            <Tag color="volcano" variant="filled" style={{ marginInlineEnd: 0 }}>
              复用率 {s.reuseRatio}%
            </Tag>
          </div>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 6 }}>
            <Typography.Text strong className="font-mono-num" style={{ fontSize: 20, color: "#C85A32" }}>
              {formatDays(s.totalDays)}d
            </Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              已排期 {s.includedTotal} 项预估净人天
            </Typography.Text>
          </div>
          <Progress
            percent={s.reuseRatio}
            size="small"
            showInfo={false}
            strokeColor="#2F6F5E"
            railColor="#EFE8DC"
            style={{ marginBottom: 8 }}
          />
          <Space size={4} wrap style={{ marginBottom: 6 }}>
            {phaseEntries.map(({ phase, days }) => {
              const meta = PHASE_META[phase];
              return (
                <Tag
                  key={phase}
                  variant="filled"
                  className="font-mono-num"
                  style={{
                    marginInlineEnd: 0,
                    fontSize: 11.5,
                    color: meta.color,
                    backgroundColor: meta.bgColor,
                  }}
                >
                  {meta.label} {formatDays(days)}d
                </Tag>
              );
            })}
          </Space>
          <Space size={6} wrap>
            <Tag color="green" variant="filled" style={{ marginInlineEnd: 0 }}>
              复用 {s.reuseCount}
            </Tag>
            <Tag color="gold" variant="filled" style={{ marginInlineEnd: 0 }}>
              改造 {s.adaptCount}
            </Tag>
            <Tag color="volcano" variant="filled" style={{ marginInlineEnd: 0 }}>
              新增 {s.newCount}
            </Tag>
            {s.pendingCount > 0 ? (
              <Tag variant="filled" style={{ marginInlineEnd: 0 }}>
                待评 {s.pendingCount}
              </Tag>
            ) : null}
          </Space>
        </Card>
      );
    },

    renderSourceFilter: (value, onChange) => (
      <Select
        aria-label="按底座来源筛选"
        value={value}
        style={{ width: 132 }}
        onChange={(next) => onChange(next as "all" | ReuseSource)}
        options={[
          { value: "all", label: "全部来源" },
          ...Object.values(overlay.sources).map((src) => ({
            value: src.id,
            label: src.label,
          })),
        ]}
      />
    ),

    renderTableCell: (item: RequirementItem) => {
      const meta = getMeta(item.id);
      if (!meta) {
        return (
          <Tag variant="filled" style={{ marginInlineEnd: 0, color: "#696259" }}>
            待评估
          </Tag>
        );
      }
      const desc = overlay.sources[meta.source];
      const style = SOURCE_STYLE[meta.source];
      return (
        <Space size={6}>
          <Tag
            variant="filled"
            style={{
              marginInlineEnd: 0,
              color: style.color,
              backgroundColor: style.bgColor,
            }}
          >
            {desc.short}
          </Tag>
          <Typography.Text className="font-mono-num" style={{ fontSize: 12.5, fontWeight: 500 }}>
            {formatDays(meta.effortDays)}d
          </Typography.Text>
        </Space>
      );
    },

    renderDrawerSection: (item: RequirementItem) => {
      const existing = getMeta(item.id);
      const fallback: InternalItemMeta = {
        source: "new",
        baseRef: "",
        effortDays: 0,
        vendorNote: "",
      };
      return (
        <InternalDrawerSection
          item={item}
          meta={existing ?? fallback}
          isPending={!existing}
          overlay={overlay}
          onUpdate={(patch) => updateInternalMeta(item.id, patch)}
        />
      );
    },

    exportXlsx: async (currentDoc: ScopeDocument, opts) => {
      return await downloadInternalXlsx(currentDoc, internalMap, overlay, {
        phaseScope: opts?.phaseScope ?? exportPhaseScope,
        onlyIncluded: opts?.onlyIncluded,
      });
    },
  };
}
