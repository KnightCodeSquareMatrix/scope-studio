import { useEffect, useState } from "react";
import { DeleteOutlined, FolderAddOutlined, PlusOutlined } from "@ant-design/icons";
import {
  Breadcrumb,
  Button,
  Card,
  Divider,
  Drawer,
  Empty,
  Grid,
  Input,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import { formatModulePhaseSummary, PHASE_META, PHASE_ORDER } from "../lib/phases";
import type { SelectedTarget } from "../lib/store";
import type {
  InternalPlugin,
  PhaseId,
  RequirementItem,
  RequirementModule,
  RequirementTier,
  ScopeDocument,
  TierId,
} from "../types/scope";

export interface DetailDrawerProps {
  open: boolean;
  doc: ScopeDocument;
  selected: SelectedTarget;
  onClose: () => void;
  onSelect: (target: SelectedTarget) => void;
  onUpdateProject: (patch: Partial<ScopeDocument["project"]>) => void;
  onAddModule: (tierId: TierId, title?: string) => string;
  onUpdateModule: (moduleId: string, patch: Partial<RequirementModule>) => void;
  onDeleteModule: (moduleId: string) => void;
  onAddItem: (moduleId: string, partial?: Partial<RequirementItem>) => string;
  onUpdateItem: (itemId: string, patch: Partial<RequirementItem>) => void;
  onMoveItem: (itemId: string, targetModuleId: string) => void;
  onDeleteItem: (itemId: string) => void;
  onSetItemPhase?: (itemId: string, phase: PhaseId) => void;
  onSetModulePhase?: (moduleId: string, phase: PhaseId) => void;
  onSetTierPhase?: (tierId: TierId, phase: PhaseId) => void;
  internalPlugin?: InternalPlugin;
  onNotify?: (message: string, tone?: "success" | "error" | "info") => void;
}

function QuickPhaseBar({
  label,
  disabled,
  onSelectPhase,
}: {
  label: string;
  disabled: boolean;
  onSelectPhase: (phase: PhaseId) => void;
}) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 8,
        padding: "6px 10px",
        borderRadius: 6,
        backgroundColor: "#FAF7F2",
        border: "1px solid #EFE8DC",
      }}
    >
      <Typography.Text type="secondary" style={{ fontSize: 12, flexShrink: 0 }}>
        {label}
      </Typography.Text>
      <Space size={4} wrap>
        {PHASE_ORDER.map((phase) => {
          const meta = PHASE_META[phase];
          return (
            <Button
              key={phase}
              size="small"
              disabled={disabled}
              onClick={() => onSelectPhase(phase)}
              style={{
                fontSize: 12,
                color: meta.color,
                borderColor: meta.borderColor,
                backgroundColor: meta.bgColor,
              }}
            >
              {meta.shortLabel}
            </Button>
          );
        })}
      </Space>
    </div>
  );
}

function ProjectEditor({
  project,
  onUpdateProject,
}: {
  project: ScopeDocument["project"];
  onUpdateProject: (patch: Partial<ScopeDocument["project"]>) => void;
}) {
  const [title, setTitle] = useState(project.title);
  const [subtitle, setSubtitle] = useState(project.subtitle);
  const [version, setVersion] = useState(project.version);
  const [clientName, setClientName] = useState(project.clientName);
  const [updatedAt, setUpdatedAt] = useState(project.updatedAt);

  useEffect(() => {
    setTitle(project.title);
    setSubtitle(project.subtitle);
    setVersion(project.version);
    setClientName(project.clientName);
    setUpdatedAt(project.updatedAt);
  }, [project]);

  const commit = (field: keyof ScopeDocument["project"], value: string) => {
    if (value !== project[field]) onUpdateProject({ [field]: value });
  };

  return (
    <Space orientation="vertical" size={14} style={{ width: "100%" }}>
      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
          项目名称
        </Typography.Text>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => commit("title", title)}
          onPressEnter={() => commit("title", title)}
          placeholder="输入项目名称"
        />
      </div>
      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
          副标题 / 项目说明
        </Typography.Text>
        <Input.TextArea
          rows={2}
          value={subtitle}
          onChange={(e) => setSubtitle(e.target.value)}
          onBlur={() => commit("subtitle", subtitle)}
          placeholder="概述建设目标与范围边界"
        />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
            版本号
          </Typography.Text>
          <Input
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            onBlur={() => commit("version", version)}
            onPressEnter={() => commit("version", version)}
            placeholder="如 v1.0"
          />
        </div>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
            更新日期
          </Typography.Text>
          <Input
            value={updatedAt}
            onChange={(e) => setUpdatedAt(e.target.value)}
            onBlur={() => commit("updatedAt", updatedAt)}
            onPressEnter={() => commit("updatedAt", updatedAt)}
            placeholder="YYYY-MM-DD"
          />
        </div>
      </div>
      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
          客户方名称
        </Typography.Text>
        <Input
          value={clientName}
          onChange={(e) => setClientName(e.target.value)}
          onBlur={() => commit("clientName", clientName)}
          onPressEnter={() => commit("clientName", clientName)}
          placeholder="填写甲方或客户主体名称"
        />
      </div>
    </Space>
  );
}

function TierOverview({
  tier,
  modules,
  onSelectModule,
  onAddModule,
  onBatchTierPhase,
}: {
  tier: RequirementTier;
  modules: RequirementModule[];
  onSelectModule: (moduleId: string) => void;
  onAddModule: (tierId: TierId) => void;
  onBatchTierPhase: (phase: PhaseId) => void;
}) {
  const totalItems = modules.reduce((sum, mod) => sum + mod.items.length, 0);

  return (
    <Space orientation="vertical" size={14} style={{ width: "100%" }}>
      <Card size="small" variant="outlined" style={{ backgroundColor: "#FAF7F2" }}>
        <Space orientation="vertical" size={8} style={{ width: "100%" }}>
          <Space size={8}>
            <Tag color="volcano" variant="filled" style={{ marginInlineEnd: 0 }}>
              {tier.code} {tier.name}
            </Tag>
            <Tag variant="filled" style={{ marginInlineEnd: 0 }}>
              {tier.stage}
            </Tag>
          </Space>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 0, fontSize: 13 }}>
            {tier.desc}
          </Typography.Paragraph>
        </Space>
      </Card>

      <QuickPhaseBar
        label="整章快速排期"
        disabled={totalItems === 0}
        onSelectPhase={onBatchTierPhase}
      />

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Typography.Text strong style={{ fontSize: 13 }}>
          包含模块（{modules.length}）
        </Typography.Text>
        <Button
          type="primary"
          size="small"
          icon={<FolderAddOutlined />}
          onClick={() => onAddModule(tier.id)}
        >
          新增模块
        </Button>
      </div>

      {modules.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="该层级暂无模块" />
      ) : (
        <Space orientation="vertical" size={8} style={{ width: "100%" }}>
          {modules.map((mod) => {
            const phaseSummary =
              mod.items.length === 0
                ? "0 项"
                : formatModulePhaseSummary(mod.items) || "暂不做";
            return (
              <Card
                key={mod.id}
                size="small"
                hoverable
                onClick={() => onSelectModule(mod.id)}
                styles={{ body: { padding: "10px 12px" } }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <Space size={6} style={{ minWidth: 0 }}>
                    <Typography.Text code className="font-mono-num">
                      {mod.code}
                    </Typography.Text>
                    <Typography.Text strong ellipsis>
                      {mod.title}
                    </Typography.Text>
                  </Space>
                  <Tag className="font-mono-num" variant="filled" style={{ marginInlineEnd: 0, flexShrink: 0 }}>
                    {phaseSummary}
                  </Tag>
                </div>
              </Card>
            );
          })}
        </Space>
      )}
    </Space>
  );
}

function ModuleEditor({
  mod,
  tiers,
  onUpdateModule,
  onDeleteModule,
  onAddItem,
  onSelectItem,
  onBatchModulePhase,
}: {
  mod: RequirementModule;
  tiers: RequirementTier[];
  onUpdateModule: (moduleId: string, patch: Partial<RequirementModule>) => void;
  onDeleteModule: () => void;
  onAddItem: () => void;
  onSelectItem: (itemId: string) => void;
  onBatchModulePhase: (phase: PhaseId) => void;
}) {
  const [code, setCode] = useState(mod.code);
  const [title, setTitle] = useState(mod.title);
  const [desc, setDesc] = useState(mod.desc);

  useEffect(() => {
    setCode(mod.code);
    setTitle(mod.title);
    setDesc(mod.desc);
  }, [mod]);

  return (
    <Space orientation="vertical" size={14} style={{ width: "100%" }}>
      <div style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: 10 }}>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
            模块编号
          </Typography.Text>
          <Input
            value={code}
            className="font-mono-num"
            onChange={(e) => setCode(e.target.value)}
            onBlur={() => code !== mod.code && onUpdateModule(mod.id, { code })}
            onPressEnter={() => code !== mod.code && onUpdateModule(mod.id, { code })}
          />
        </div>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
            所属优先级
          </Typography.Text>
          <Select
            value={mod.tierId}
            style={{ width: "100%" }}
            onChange={(next) => onUpdateModule(mod.id, { tierId: next })}
            options={tiers.map((tier) => ({
              value: tier.id,
              label: `${tier.code} ${tier.name}（${tier.stage}）`,
            }))}
          />
        </div>
      </div>

      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
          模块名称
        </Typography.Text>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title !== mod.title && onUpdateModule(mod.id, { title })}
          onPressEnter={() => title !== mod.title && onUpdateModule(mod.id, { title })}
        />
      </div>

      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
          模块说明
        </Typography.Text>
        <Input.TextArea
          autoSize={{ minRows: 4, maxRows: 10 }}
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          onBlur={() => desc !== mod.desc && onUpdateModule(mod.id, { desc })}
          placeholder="描述模块建设职责与核心目标"
        />
      </div>

      <Divider style={{ margin: "4px 0" }} />

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Typography.Text strong style={{ fontSize: 13 }}>
          下属功能条目（{mod.items.length}）
        </Typography.Text>
        <Button type="primary" size="small" icon={<PlusOutlined />} onClick={onAddItem}>
          新增子功能
        </Button>
      </div>

      <QuickPhaseBar
        label="整组快速排期"
        disabled={mod.items.length === 0}
        onSelectPhase={onBatchModulePhase}
      />

      <Space orientation="vertical" size={6} style={{ width: "100%" }}>
        {mod.items.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无子功能条目" />
        ) : (
          mod.items.map((item) => {
            const phaseMeta = PHASE_META[item.phase];
            return (
              <Button
                key={item.id}
                type="text"
                block
                onClick={() => onSelectItem(item.id)}
                style={{
                  height: "auto",
                  padding: "8px 10px",
                  textAlign: "left",
                  border: "1px solid #EFE8DC",
                  backgroundColor: "#FFFFFF",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", gap: 8 }}>
                  <Space size={6} style={{ minWidth: 0 }}>
                    <Typography.Text code className="font-mono-num">
                      {item.code}
                    </Typography.Text>
                    <Typography.Text ellipsis>{item.title}</Typography.Text>
                  </Space>
                  <Tag
                    variant="filled"
                    style={{
                      marginInlineEnd: 0,
                      flexShrink: 0,
                      color: phaseMeta.color,
                      backgroundColor: phaseMeta.bgColor,
                      border: `1px solid ${phaseMeta.borderColor}`,
                    }}
                  >
                    {phaseMeta.label}
                  </Tag>
                </div>
              </Button>
            );
          })
        )}
      </Space>

      <Divider style={{ margin: "6px 0" }} />
      <Popconfirm
        title="确认删除此模块？"
        description={`将连同其下属 ${mod.items.length} 条功能一并移除（可按 Ctrl/Cmd + Z 撤销）。`}
        okText="删除"
        cancelText="取消"
        okButtonProps={{ danger: true }}
        onConfirm={onDeleteModule}
      >
        <Button danger block icon={<DeleteOutlined />}>
          删除当前模块
        </Button>
      </Popconfirm>
    </Space>
  );
}

function ItemEditor({
  item,
  moduleId,
  modules,
  onUpdateItem,
  onSetItemPhase,
  onMoveItem,
  onDeleteItem,
  internalSection,
}: {
  item: RequirementItem;
  moduleId: string;
  modules: RequirementModule[];
  onUpdateItem: (itemId: string, patch: Partial<RequirementItem>) => void;
  onSetItemPhase?: (itemId: string, phase: PhaseId) => void;
  onMoveItem: (itemId: string, targetModuleId: string) => void;
  onDeleteItem: () => void;
  internalSection?: React.ReactNode;
}) {
  const [code, setCode] = useState(item.code);
  const [title, setTitle] = useState(item.title);
  const [desc, setDesc] = useState(item.desc);
  const [acceptance, setAcceptance] = useState(item.acceptance);
  const [clientNote, setClientNote] = useState(item.clientNote);

  useEffect(() => {
    setCode(item.code);
    setTitle(item.title);
    setDesc(item.desc);
    setAcceptance(item.acceptance);
    setClientNote(item.clientNote);
  }, [item]);

  return (
    <Space orientation="vertical" size={10} style={{ width: "100%" }}>
      <div style={{ display: "grid", gridTemplateColumns: "112px 1fr", gap: 10 }}>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 2 }}>
            需求编号
          </Typography.Text>
          <Input
            value={code}
            className="font-mono-num"
            onChange={(e) => setCode(e.target.value)}
            onBlur={() => code !== item.code && onUpdateItem(item.id, { code })}
            onPressEnter={() => code !== item.code && onUpdateItem(item.id, { code })}
          />
        </div>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 2 }}>
            功能名称
          </Typography.Text>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title !== item.title && onUpdateItem(item.id, { title })}
            onPressEnter={() => title !== item.title && onUpdateItem(item.id, { title })}
          />
        </div>
      </div>

      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
          规划期数
        </Typography.Text>
        <Segmented
          block
          value={item.phase}
          onChange={(val) => {
            const nextPhase = val as PhaseId;
            if (onSetItemPhase) onSetItemPhase(item.id, nextPhase);
            else onUpdateItem(item.id, { phase: nextPhase, included: nextPhase !== "none" });
          }}
          options={PHASE_ORDER.map((phase) => ({
            value: phase,
            label: (
              <span
                style={{
                  color: PHASE_META[phase].color,
                  fontWeight: item.phase === phase ? 600 : 400,
                }}
              >
                {PHASE_META[phase].label}
              </span>
            ),
          }))}
        />
      </div>

      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 2 }}>
          所属模块
        </Typography.Text>
        <Select
          value={moduleId}
          style={{ width: "100%" }}
          showSearch={{ optionFilterProp: "label" }}
          onChange={(nextModuleId) => onMoveItem(item.id, nextModuleId)}
          options={modules.map((mod) => ({
            value: mod.id,
            label: `${mod.code} ${mod.title}`,
          }))}
        />
      </div>

      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 2 }}>
          业务功能说明
        </Typography.Text>
        <Input.TextArea
          autoSize={{ minRows: 5, maxRows: 12 }}
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          onBlur={() => desc !== item.desc && onUpdateItem(item.id, { desc })}
          placeholder="详细描述该功能的业务流程、规则边界与交互范围"
        />
      </div>

      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 2 }}>
          验收标准
        </Typography.Text>
        <Input.TextArea
          autoSize={{ minRows: 3, maxRows: 8 }}
          value={acceptance}
          onChange={(e) => setAcceptance(e.target.value)}
          onBlur={() => acceptance !== item.acceptance && onUpdateItem(item.id, { acceptance })}
          placeholder="定义上线交付时的核心核验指标与异常边界"
        />
      </div>

      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 2 }}>
          客户备注
        </Typography.Text>
        <Input.TextArea
          autoSize={{ minRows: 2, maxRows: 6 }}
          value={clientNote}
          onChange={(e) => setClientNote(e.target.value)}
          onBlur={() => clientNote !== item.clientNote && onUpdateItem(item.id, { clientNote })}
          placeholder="记录客户方评审意见、暂缓原因或补充说明"
        />
      </div>

      {internalSection}

      <Divider style={{ margin: "2px 0" }} />
      <Popconfirm
        title="确认删除此功能条目？"
        description="删除后可通过 Ctrl/Cmd + Z 撤销恢复。"
        okText="删除"
        cancelText="取消"
        okButtonProps={{ danger: true }}
        onConfirm={onDeleteItem}
      >
        <Button danger block icon={<DeleteOutlined />}>
          删除当前功能
        </Button>
      </Popconfirm>
    </Space>
  );
}

export function DetailDrawer({
  open,
  doc,
  selected,
  onClose,
  onSelect,
  onUpdateProject,
  onAddModule,
  onUpdateModule,
  onDeleteModule,
  onAddItem,
  onUpdateItem,
  onMoveItem,
  onDeleteItem,
  onSetItemPhase,
  onSetModulePhase,
  onSetTierPhase,
  internalPlugin,
  onNotify,
}: DetailDrawerProps) {
  const screens = Grid.useBreakpoint();
  const drawerSize = screens.sm === false ? "100%" : 480;

  const activeTier =
    selected?.kind === "tier" ? doc.tiers.find((t) => t.id === selected.tierId) : undefined;
  const activeModule =
    selected?.kind === "module" ? doc.modules.find((m) => m.id === selected.moduleId) : undefined;
  const activeItemEntry =
    selected?.kind === "item"
      ? doc.modules
          .flatMap((mod) => mod.items.map((item) => ({ mod, item })))
          .find(({ item }) => item.id === selected.itemId)
      : undefined;

  const currentTier =
    activeTier ??
    (activeModule
      ? doc.tiers.find((t) => t.id === activeModule.tierId)
      : activeItemEntry
        ? doc.tiers.find((t) => t.id === activeItemEntry.mod.tierId)
        : undefined);

  const titleLabel = activeItemEntry
    ? `功能详情 · ${activeItemEntry.item.code}`
    : activeModule
      ? `模块编辑 · ${activeModule.code}`
      : activeTier
        ? `章节概览 · ${activeTier.code} ${activeTier.name}`
        : "项目信息编辑";

  const breadcrumbItems = [
    {
      title: <a onClick={() => onSelect({ kind: "project" })}>项目</a>,
    },
    ...(currentTier
      ? [
          {
            title: (
              <a onClick={() => onSelect({ kind: "tier", tierId: currentTier.id })}>
                {currentTier.code} {currentTier.name}
              </a>
            ),
          },
        ]
      : []),
    ...(activeModule
      ? [{ title: activeModule.code }]
      : activeItemEntry
        ? [
            {
              title: (
                <a onClick={() => onSelect({ kind: "module", moduleId: activeItemEntry.mod.id })}>
                  {activeItemEntry.mod.code}
                </a>
              ),
            },
            { title: activeItemEntry.item.code },
          ]
        : []),
  ];

  const safeUpdate = (fn: () => void) => {
    try {
      fn();
    } catch (error) {
      onNotify?.(error instanceof Error ? error.message : "更新失败", "error");
    }
  };

  const handleDrawerClose = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    onClose();
  };

  return (
    <Drawer
      title={titleLabel}
      open={open}
      onClose={handleDrawerClose}
      size={drawerSize}
      destroyOnHidden
      styles={{ body: { padding: "12px 20px 16px" } }}
    >
      {selected?.kind && selected.kind !== "project" && (
        <Breadcrumb items={breadcrumbItems} style={{ marginBottom: 10, fontSize: 12 }} />
      )}

      {activeItemEntry ? (
        <ItemEditor
          key={activeItemEntry.item.id}
          item={activeItemEntry.item}
          moduleId={activeItemEntry.mod.id}
          modules={doc.modules}
          onUpdateItem={(id, patch) => safeUpdate(() => onUpdateItem(id, patch))}
          onSetItemPhase={
            onSetItemPhase
              ? (id, nextPhase) => safeUpdate(() => onSetItemPhase(id, nextPhase))
              : undefined
          }
          onMoveItem={(id, targetModuleId) =>
            safeUpdate(() => {
              onMoveItem(id, targetModuleId);
              onNotify?.("已迁移所属模块", "success");
            })
          }
          onDeleteItem={() => {
            const parentModId = activeItemEntry.mod.id;
            onDeleteItem(activeItemEntry.item.id);
            onSelect({ kind: "module", moduleId: parentModId });
            onNotify?.("已删除功能条目", "info");
          }}
          internalSection={internalPlugin?.renderDrawerSection?.(activeItemEntry.item)}
        />
      ) : activeModule ? (
        <ModuleEditor
          key={activeModule.id}
          mod={activeModule}
          tiers={doc.tiers}
          onUpdateModule={(id, patch) => safeUpdate(() => onUpdateModule(id, patch))}
          onDeleteModule={() => {
            const tierId = activeModule.tierId;
            onDeleteModule(activeModule.id);
            onSelect({ kind: "tier", tierId });
            onNotify?.("已删除模块", "info");
          }}
          onAddItem={() => {
            const newId = onAddItem(activeModule.id, { title: "新功能", included: true });
            onSelect({ kind: "item", itemId: newId });
            onNotify?.("已新增子功能", "success");
          }}
          onSelectItem={(itemId) => onSelect({ kind: "item", itemId })}
          onBatchModulePhase={(phase) =>
            safeUpdate(() => {
              if (onSetModulePhase) {
                onSetModulePhase(activeModule.id, phase);
              } else {
                for (const item of activeModule.items) {
                  if (onSetItemPhase) onSetItemPhase(item.id, phase);
                  else onUpdateItem(item.id, { phase, included: phase !== "none" });
                }
              }
              onNotify?.(
                `已将「${activeModule.title}」全部条目设为${PHASE_META[phase].label}`,
                phase === "none" ? "info" : "success",
              );
            })
          }
        />
      ) : activeTier ? (
        <TierOverview
          tier={activeTier}
          modules={doc.modules.filter((mod) => mod.tierId === activeTier.id)}
          onSelectModule={(moduleId) => onSelect({ kind: "module", moduleId })}
          onAddModule={(tierId) => {
            const modId = onAddModule(tierId, "新功能模块");
            onSelect({ kind: "module", moduleId: modId });
            onNotify?.("已新增功能模块", "success");
          }}
          onBatchTierPhase={(phase) =>
            safeUpdate(() => {
              if (onSetTierPhase) {
                onSetTierPhase(activeTier.id, phase);
              } else {
                for (const mod of doc.modules) {
                  if (mod.tierId !== activeTier.id) continue;
                  for (const item of mod.items) {
                    if (onSetItemPhase) onSetItemPhase(item.id, phase);
                    else onUpdateItem(item.id, { phase, included: phase !== "none" });
                  }
                }
              }
              onNotify?.(
                `已将「${activeTier.code} ${activeTier.name}」全部条目设为${PHASE_META[phase].label}`,
                phase === "none" ? "info" : "success",
              );
            })
          }
        />
      ) : (
        <ProjectEditor
          project={doc.project}
          onUpdateProject={(patch) => safeUpdate(() => onUpdateProject(patch))}
        />
      )}
    </Drawer>
  );
}
