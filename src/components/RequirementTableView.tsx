import { useMemo, useState } from "react";
import {
  CheckSquareOutlined,
  DownOutlined,
  FolderAddOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import {
  Button,
  Card,
  Col,
  Dropdown,
  Empty,
  Input,
  Modal,
  Progress,
  Row,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { MenuProps, TableColumnsType } from "antd";
import {
  defaultPhaseForTier,
  matchesPhaseFilter,
  PHASE_META,
  PHASE_ORDER,
  summarizePhases,
} from "../lib/phases";
import type { SelectedTarget } from "../lib/store";
import type {
  InternalPlugin,
  PhaseId,
  RequirementItem,
  ReuseSource,
  ScopeDocument,
  ScopeFilterState,
  TablePhaseFilter,
  TierId,
} from "../types/scope";

export interface RequirementTableViewProps {
  doc: ScopeDocument;
  filters: ScopeFilterState;
  onFiltersChange: (next: ScopeFilterState) => void;
  selected: SelectedTarget;
  onOpenInspector: (target: SelectedTarget) => void;
  onSetItemPhase: (itemId: string, phase: PhaseId) => void;
  onBatchSetPhase: (itemIds: string[], phase: PhaseId) => void;
  onAddModule: (tierId: TierId, title?: string) => string;
  onAddItem: (moduleId: string, partial?: Partial<RequirementItem>) => string;
  matchInternalSource?: (itemId: string, source: ReuseSource) => boolean;
  internalPlugin?: InternalPlugin;
  onNotify?: (message: string, tone?: "success" | "error" | "info") => void;
}

interface TableRowData {
  id: string;
  code: string;
  title: string;
  desc: string;
  phase: PhaseId;
  clientNote: string;
  moduleId: string;
  moduleCode: string;
  moduleTitle: string;
  tierId: TierId;
  tierCode: string;
  tierName: string;
  tierStage: string;
  item: RequirementItem;
}

const TIER_VISUAL: Record<TierId, { color: string; tagColor: string }> = {
  p0: { color: "#C85A32", tagColor: "volcano" },
  p1: { color: "#B87D3B", tagColor: "gold" },
  p2: { color: "#2F6F5E", tagColor: "green" },
};

function PhaseOptionLabel({ phase }: { phase: PhaseId }) {
  const meta = PHASE_META[phase];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: meta.color, fontWeight: 500 }}>
      <span
        aria-hidden="true"
        style={{
          width: 7,
          height: 7,
          borderRadius: "50%",
          backgroundColor: meta.color,
          flexShrink: 0,
        }}
      />
      <span>{meta.label}</span>
    </span>
  );
}

export function RequirementTableView({
  doc,
  filters,
  onFiltersChange,
  selected,
  onOpenInspector,
  onSetItemPhase,
  onBatchSetPhase,
  onAddModule,
  onAddItem,
  matchInternalSource,
  internalPlugin,
  onNotify,
}: RequirementTableViewProps) {
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [pageSizeMode, setPageSizeMode] = useState<50 | 100 | "all">(50);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const [moduleModalOpen, setModuleModalOpen] = useState(false);
  const [newModTier, setNewModTier] = useState<TierId>("p0");
  const [newModTitle, setNewModTitle] = useState("");

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [newItemModuleId, setNewItemModuleId] = useState<string>(doc.modules[0]?.id ?? "");
  const [newItemTitle, setNewItemTitle] = useState("");
  const [newItemDesc, setNewItemDesc] = useState("");
  const [newItemPhase, setNewItemPhase] = useState<PhaseId>("phase1");

  const counts = useMemo(() => summarizePhases(doc), [doc]);

  const tierMap = useMemo(
    () => new Map(doc.tiers.map((tier) => [tier.id, tier])),
    [doc.tiers],
  );

  const tierStats = useMemo(() => {
    return doc.tiers.map((tier) => {
      const mods = doc.modules.filter((m) => m.tierId === tier.id);
      const counts: Record<PhaseId, number> = { phase1: 0, phase2: 0, phase3: 0, none: 0 };
      let total = 0;
      for (const mod of mods) {
        total += mod.items.length;
        for (const item of mod.items) {
          counts[item.phase] += 1;
        }
      }
      const active = total - counts.none;
      const percent = total > 0 ? Math.round((active / total) * 100) : 0;
      return { tier, total, active, counts, percent };
    });
  }, [doc]);

  const filteredRows = useMemo<TableRowData[]>(() => {
    const query = filters.search.trim().toLowerCase();
    const rows: TableRowData[] = [];

    for (const mod of doc.modules) {
      if (filters.tier !== "all" && mod.tierId !== filters.tier) continue;
      const tier = tierMap.get(mod.tierId);
      if (!tier) continue;

      for (const item of mod.items) {
        if (!matchesPhaseFilter(item.phase, filters.phase)) continue;
        if (filters.source !== "all" && matchInternalSource) {
          if (!matchInternalSource(item.id, filters.source)) continue;
        }
        if (query) {
          const haystack = [
            item.code,
            item.title,
            item.desc,
            item.acceptance,
            item.clientNote,
            mod.code,
            mod.title,
          ]
            .join("\n")
            .toLowerCase();
          if (!haystack.includes(query)) continue;
        }

        rows.push({
          id: item.id,
          code: item.code,
          title: item.title,
          desc: item.desc,
          phase: item.phase,
          clientNote: item.clientNote,
          moduleId: mod.id,
          moduleCode: mod.code,
          moduleTitle: mod.title,
          tierId: mod.tierId,
          tierCode: tier.code,
          tierName: tier.name,
          tierStage: tier.stage,
          item,
        });
      }
    }
    return rows;
  }, [doc.modules, filters, matchInternalSource, tierMap]);

  const visibleIdSet = useMemo(() => new Set(filteredRows.map((r) => r.id)), [filteredRows]);
  const effectiveSelectedKeys = useMemo(
    () => selectedRowKeys.filter((id) => visibleIdSet.has(id)),
    [selectedRowKeys, visibleIdSet],
  );

  const summaryCardNode = internalPlugin?.renderSummaryCard?.(doc);
  const hasSummaryCard = Boolean(summaryCardNode);
  const selectedItemId = selected?.kind === "item" ? selected.itemId : null;

  const handleOpenCreateModule = () => {
    setNewModTier(filters.tier === "all" ? "p0" : filters.tier);
    setNewModTitle("");
    setModuleModalOpen(true);
  };

  const handleConfirmCreateModule = () => {
    const title = newModTitle.trim();
    if (!title) {
      onNotify?.("请输入模块名称", "error");
      return;
    }
    const id = onAddModule(newModTier, title);
    setModuleModalOpen(false);
    onNotify?.("已新增功能模块", "success");
    onOpenInspector({ kind: "module", moduleId: id });
  };

  const handleOpenCreateItem = () => {
    const matchingMod =
      (filters.tier !== "all"
        ? doc.modules.find((m) => m.tierId === filters.tier)
        : undefined) ?? doc.modules[0];
    if (!matchingMod) {
      onNotify?.("请先新增至少一个功能模块", "info");
      handleOpenCreateModule();
      return;
    }
    setNewItemModuleId(matchingMod.id);
    setNewItemTitle("");
    setNewItemDesc("");
    setNewItemPhase(defaultPhaseForTier(matchingMod.tierId));
    setItemModalOpen(true);
  };

  const handleConfirmCreateItem = () => {
    const title = newItemTitle.trim();
    if (!title) {
      onNotify?.("请输入功能名称", "error");
      return;
    }
    if (!newItemModuleId) {
      onNotify?.("请选择所属模块", "error");
      return;
    }
    const id = onAddItem(newItemModuleId, {
      title,
      desc: newItemDesc.trim(),
      phase: newItemPhase,
      included: newItemPhase !== "none",
    });
    setItemModalOpen(false);
    onNotify?.("已新增功能条目", "success");
    onOpenInspector({ kind: "item", itemId: id });
  };

  const columns: TableColumnsType<TableRowData> = [
    {
      title: "编号",
      dataIndex: "code",
      key: "code",
      width: 105,
      render: (code: string) => (
        <Typography.Text code className="font-mono-num" style={{ fontSize: 12 }}>
          {code}
        </Typography.Text>
      ),
    },
    {
      title: "优先级",
      dataIndex: "tierId",
      key: "tierId",
      width: 115,
      render: (_: TierId, row: TableRowData) => (
        <Space orientation="vertical" size={2}>
          <Tag
            color={TIER_VISUAL[row.tierId].tagColor}
            variant="filled"
            style={{ marginInlineEnd: 0, fontWeight: 600 }}
          >
            {row.tierCode} {row.tierName}
          </Tag>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
            {row.tierStage}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: "所属模块",
      dataIndex: "moduleTitle",
      key: "moduleTitle",
      width: 190,
      render: (_: string, row: TableRowData) => (
        <Typography.Link
          onClick={() => onOpenInspector({ kind: "module", moduleId: row.moduleId })}
          style={{ color: "#1F1D1A", fontSize: 13 }}
        >
          <span className="font-mono-num" style={{ color: "#696259", marginRight: 4 }}>
            {row.moduleCode}
          </span>
          {row.moduleTitle}
        </Typography.Link>
      ),
    },
    {
      title: "功能名称与业务说明",
      dataIndex: "title",
      key: "title",
      render: (_: string, row: TableRowData) => (
        <div style={{ minWidth: 220 }}>
          <Space size={6} wrap style={{ marginBottom: 2 }}>
            <Typography.Text strong style={{ fontSize: 13.5 }}>
              {row.title}
            </Typography.Text>
            {row.clientNote.trim() ? (
              <Tag color="default" variant="filled" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                含备注
              </Tag>
            ) : null}
          </Space>
          {row.desc ? (
            <Typography.Paragraph
              type="secondary"
              ellipsis={{ rows: 2 }}
              style={{ marginBottom: 0, fontSize: 12.5, lineHeight: 1.5 }}
            >
              {row.desc}
            </Typography.Paragraph>
          ) : null}
        </div>
      ),
    },
    {
      title: "规划期数",
      dataIndex: "phase",
      key: "phase",
      width: 115,
      align: "center",
      render: (phase: PhaseId, row: TableRowData) => (
        <Select
          size="small"
          aria-label={`${row.title} 规划期数`}
          value={phase}
          style={{ width: 98 }}
          onChange={(nextPhase) => onSetItemPhase(row.id, nextPhase as PhaseId)}
          options={PHASE_ORDER.map((id) => ({
            value: id,
            label: <PhaseOptionLabel phase={id} />,
          }))}
        />
      ),
    },
    ...(import.meta.env.MODE !== "client" && internalPlugin?.renderTableCell
      ? [
          {
            title: "复用与人天",
            key: "internalEvaluation",
            width: 150,
            render: (_: unknown, row: TableRowData) => internalPlugin.renderTableCell?.(row.item),
          },
        ]
      : []),
    {
      title: "操作",
      key: "action",
      width: 76,
      align: "center" as const,
      render: (_: unknown, row: TableRowData) => (
        <Button
          type="link"
          size="small"
          onClick={() => onOpenInspector({ kind: "item", itemId: row.id })}
        >
          编辑
        </Button>
      ),
    },
  ];

  const batchPhaseMenuItems: MenuProps["items"] = PHASE_ORDER.map((phase) => ({
    key: phase,
    label: (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <span
          aria-hidden="true"
          style={{
            width: 7,
            height: 7,
            borderRadius: "50%",
            backgroundColor: PHASE_META[phase].color,
          }}
        />
        <span>设为 {PHASE_META[phase].label}</span>
      </span>
    ),
    onClick: () => {
      const count = effectiveSelectedKeys.length;
      if (count === 0) return;
      onBatchSetPhase(effectiveSelectedKeys, phase);
      onNotify?.(
        `已将 ${count} 项功能设为${PHASE_META[phase].label}`,
        phase === "none" ? "info" : "success",
      );
      setSelectedRowKeys([]);
    },
  }));

  return (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      <Row gutter={[14, 14]}>
        {tierStats.map(({ tier, total, active, counts, percent }) => (
          <Col key={tier.id} xs={24} sm={12} lg={hasSummaryCard ? 6 : 8}>
            <Card size="small" variant="outlined" style={{ height: "100%" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <Tag
                  color={TIER_VISUAL[tier.id].tagColor}
                  variant="filled"
                  style={{ marginInlineEnd: 0, fontWeight: 600 }}
                >
                  {tier.code} {tier.name}
                </Tag>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {tier.stage}
                </Typography.Text>
              </div>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 6 }}>
                <Typography.Text strong className="font-mono-num" style={{ fontSize: 20 }}>
                  {active}
                  <Typography.Text type="secondary" style={{ fontSize: 13, fontWeight: 400 }}>
                    {" / "}{total}
                  </Typography.Text>
                </Typography.Text>
                <Typography.Text type="secondary" className="font-mono-num" style={{ fontSize: 12 }}>
                  已排期 {percent}%
                </Typography.Text>
              </div>
              <Progress
                percent={percent}
                size="small"
                showInfo={false}
                strokeColor={TIER_VISUAL[tier.id].color}
                railColor="#EFE8DC"
                style={{ marginBottom: 6 }}
              />
              <div
                className="font-mono-num"
                style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 4, fontSize: 11.5 }}
              >
                <span style={{ color: PHASE_META.phase1.color, fontWeight: 500 }}>
                  一期 {counts.phase1}
                </span>
                <span style={{ color: "#BEB4A6" }}>·</span>
                <span style={{ color: PHASE_META.phase2.color, fontWeight: 500 }}>
                  二期 {counts.phase2}
                </span>
                <span style={{ color: "#BEB4A6" }}>·</span>
                <span style={{ color: PHASE_META.phase3.color, fontWeight: 500 }}>
                  三期 {counts.phase3}
                </span>
                {counts.none > 0 ? (
                  <>
                    <span style={{ color: "#BEB4A6" }}>·</span>
                    <span style={{ color: PHASE_META.none.color }}>暂不做 {counts.none}</span>
                  </>
                ) : null}
              </div>
              <Typography.Paragraph
                type="secondary"
                style={{ marginBottom: 0, fontSize: 12, lineHeight: 1.4 }}
              >
                {tier.desc}
              </Typography.Paragraph>
            </Card>
          </Col>
        ))}
        {summaryCardNode ? (
          <Col xs={24} sm={12} lg={6}>
            {summaryCardNode}
          </Col>
        ) : null}
      </Row>

      <Card size="small" variant="outlined" styles={{ body: { padding: "12px 16px" } }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <Space size={10} wrap>
            <div className="mobile-scroll-x max-w-full overflow-x-auto">
              <Segmented
                value={filters.tier}
                onChange={(val) => {
                  setCurrentPage(1);
                  onFiltersChange({ ...filters, tier: val as "all" | TierId });
                }}
                options={[
                  { label: "全部", value: "all" },
                  { label: "01 核心", value: "p0" },
                  { label: "02 重要", value: "p1" },
                  { label: "03 附属", value: "p2" },
                ]}
              />
            </div>
            <Select
              aria-label="按规划期数筛选"
              value={filters.phase}
              style={{ width: 156 }}
              popupMatchSelectWidth={false}
              onChange={(val) => {
                setCurrentPage(1);
                onFiltersChange({ ...filters, phase: val as TablePhaseFilter });
              }}
              options={[
                { value: "all", label: `全部需求 (${counts.total})` },
                { value: "phase1", label: `1期 (${counts.phase1})` },
                { value: "phase1_2", label: `1+2期 (${counts.phase1 + counts.phase2})` },
                { value: "phase1_2_3", label: `1+2+3期 (${counts.active})` },
                { value: "phase2", label: `仅二期 (${counts.phase2})` },
                { value: "phase3", label: `仅三期 (${counts.phase3})` },
                { value: "none", label: `暂不做 (${counts.none})` },
              ]}
            />
            {internalPlugin?.renderSourceFilter?.(filters.source, (next) => {
              setCurrentPage(1);
              onFiltersChange({ ...filters, source: next });
            })}
            <div className="w-full sm:w-[200px] lg:w-[220px]" style={{ minWidth: 190 }}>
              <Input.Search
                allowClear
                value={filters.search}
                placeholder="搜索编号或名称"
                style={{ width: "100%", minWidth: 190 }}
                onChange={(e) => {
                  setCurrentPage(1);
                  onFiltersChange({ ...filters, search: e.target.value });
                }}
                onSearch={(val) => {
                  setCurrentPage(1);
                  onFiltersChange({ ...filters, search: val });
                }}
              />
            </div>
          </Space>

          <Space size={8} wrap>
            <Button icon={<FolderAddOutlined />} onClick={handleOpenCreateModule}>
              新增模块
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={handleOpenCreateItem}>
              新增功能
            </Button>
            <Dropdown
              disabled={effectiveSelectedKeys.length === 0}
              menu={{ items: batchPhaseMenuItems }}
              trigger={["click"]}
            >
              <Button
                icon={<CheckSquareOutlined />}
                disabled={effectiveSelectedKeys.length === 0}
              >
                批量设期数{effectiveSelectedKeys.length > 0 ? ` (${effectiveSelectedKeys.length})` : ""}
                <DownOutlined style={{ fontSize: 11 }} />
              </Button>
            </Dropdown>
          </Space>
        </div>
      </Card>

      <Card size="small" variant="outlined" styles={{ body: { padding: 0 } }}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE8DC] px-4 py-2.5">
          <Space size={8} wrap>
            <Typography.Text strong style={{ fontSize: 14 }}>
              需求规格清单
            </Typography.Text>
            <Tag variant="filled" style={{ marginInlineEnd: 0 }}>
              当前匹配 {filteredRows.length} 条
            </Tag>
          </Space>
          <Space size={8}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              每页展示
            </Typography.Text>
            <Select
              size="small"
              value={pageSizeMode}
              style={{ width: 92 }}
              onChange={(val) => {
                setPageSizeMode(val);
                setCurrentPage(1);
              }}
              options={[
                { value: 50, label: "50 条" },
                { value: 100, label: "100 条" },
                { value: "all", label: "全部" },
              ]}
            />
          </Space>
        </div>
        <Table<TableRowData>
          rowKey="id"
          size="middle"
          columns={columns}
          dataSource={filteredRows}
          scroll={{ x: 920 }}
          rowSelection={{
            selectedRowKeys: effectiveSelectedKeys,
            onChange: (keys) => setSelectedRowKeys(keys.map(String)),
          }}
          rowClassName={(row) =>
            row.id === selectedItemId ? "bg-[#FBECE6]/55" : ""
          }
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="暂无符合筛选条件的需求条目"
              />
            ),
          }}
          pagination={
            pageSizeMode === "all"
              ? false
              : {
                  current: currentPage,
                  pageSize: pageSizeMode,
                  showSizeChanger: false,
                  showTotal: (total, range) => `第 ${range[0]}-${range[1]} 条，共 ${total} 条`,
                  onChange: (page) => setCurrentPage(page),
                  style: { padding: "12px 16px", margin: 0 },
                }
          }
        />
      </Card>

      <Modal
        title="新增功能模块"
        open={moduleModalOpen}
        onOk={handleConfirmCreateModule}
        onCancel={() => setModuleModalOpen(false)}
        okText="创建模块"
        cancelText="取消"
        destroyOnHidden
      >
        <Space orientation="vertical" size={14} style={{ width: "100%", paddingTop: 8 }}>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
              所属优先级层级
            </Typography.Text>
            <Select
              value={newModTier}
              style={{ width: "100%" }}
              onChange={(val) => setNewModTier(val)}
              options={doc.tiers.map((tier) => ({
                value: tier.id,
                label: `${tier.code} ${tier.name}（${tier.stage}）`,
              }))}
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
              模块名称
            </Typography.Text>
            <Input
              value={newModTitle}
              onChange={(e) => setNewModTitle(e.target.value)}
              onPressEnter={handleConfirmCreateModule}
              placeholder="例如：数据分析与报表"
              autoFocus
            />
          </div>
        </Space>
      </Modal>

      <Modal
        title="新增功能条目"
        open={itemModalOpen}
        onOk={handleConfirmCreateItem}
        onCancel={() => setItemModalOpen(false)}
        okText="添加功能"
        cancelText="取消"
        destroyOnHidden
      >
        <Space orientation="vertical" size={14} style={{ width: "100%", paddingTop: 8 }}>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
              所属模块
            </Typography.Text>
            <Select
              value={newItemModuleId}
              style={{ width: "100%" }}
              showSearch={{ optionFilterProp: "label" }}
              onChange={(val) => {
                setNewItemModuleId(val);
                const targetMod = doc.modules.find((m) => m.id === val);
                if (targetMod) setNewItemPhase(defaultPhaseForTier(targetMod.tierId));
              }}
              options={doc.modules.map((mod) => ({
                value: mod.id,
                label: `${mod.code} ${mod.title}`,
              }))}
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
              功能名称
            </Typography.Text>
            <Input
              value={newItemTitle}
              onChange={(e) => setNewItemTitle(e.target.value)}
              onPressEnter={handleConfirmCreateItem}
              placeholder="输入简明功能名称"
              autoFocus
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
              业务说明（可选）
            </Typography.Text>
            <Input.TextArea
              rows={3}
              value={newItemDesc}
              onChange={(e) => setNewItemDesc(e.target.value)}
              placeholder="简述功能目标与主要交互"
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 6 }}>
              规划期数
            </Typography.Text>
            <Segmented
              block
              value={newItemPhase}
              onChange={(val) => setNewItemPhase(val as PhaseId)}
              options={PHASE_ORDER.map((phase) => ({
                value: phase,
                label: <PhaseOptionLabel phase={phase} />,
              }))}
            />
          </div>
        </Space>
      </Modal>
    </Space>
  );
}
