import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApartmentOutlined,
  CheckOutlined,
  DownOutlined,
  ExportOutlined,
  FileExcelOutlined,
  ImportOutlined,
  LockOutlined,
  RedoOutlined,
  ReloadOutlined,
  SaveOutlined,
  TableOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import {
  App as AntdApp,
  Button,
  ConfigProvider,
  Dropdown,
  Layout,
  Segmented,
  Space,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { MenuProps } from "antd";
import zhCN from "antd/locale/zh_CN";
import { EXPORT_PHASE_SCOPE_OPTIONS } from "../lib/phases";
import {
  isSameDocument,
  isSameInternalMap,
  useScopeStore,
  type SelectedTarget,
} from "../lib/store";
import { ATELIER_ANTD_THEME } from "../styles/theme";
import type {
  ExportPhaseScope,
  InternalItemMeta,
  InternalOverlay,
  InternalPlugin,
  ReuseSource,
  ScopeDocument,
  ScopeFilterState,
} from "../types/scope";
import { DetailDrawer } from "./DetailDrawer";
import { RequirementTableView } from "./RequirementTableView";
import { SimpleMindMapView } from "./SimpleMindMapView";

export interface ScopeStudioAppProps {
  initialDoc: ScopeDocument;
  storageKey: string;
  onExportXlsx?: (
    doc: ScopeDocument,
    opts: { onlyIncluded?: boolean; phaseScope?: ExportPhaseScope },
  ) => Promise<string | void> | string | void;
  initialOverlay?: InternalOverlay;
  buildInternalPlugin?: (ctx: {
    doc: ScopeDocument;
    internalMap: Record<string, InternalItemMeta>;
    overlay: InternalOverlay;
    updateInternalMeta: (itemId: string, patch: Partial<InternalItemMeta>) => void;
    exportPhaseScope: ExportPhaseScope;
  }) => InternalPlugin;
  loadRemoteState?: () => Promise<{
    doc: ScopeDocument;
    internalMap?: Record<string, InternalItemMeta>;
    updatedAt?: string;
    docRevision?: number;
    metaRevision?: number;
  } | null>;
  saveRemoteState?: (payload: {
    doc: ScopeDocument;
    internalMap: Record<string, InternalItemMeta>;
    docDirty: boolean;
    metaDirty: boolean;
    docRevision?: number;
    metaRevision?: number;
    onDocSaved?: (revision: number, updatedAt: string, doc: ScopeDocument) => void;
  }) => Promise<{ updatedAt?: string; docRevision?: number; metaRevision?: number; doc?: ScopeDocument }>;
}

const DEFAULT_FILTERS: ScopeFilterState = {
  tier: "all",
  phase: "all",
  search: "",
  source: "all",
};

const EXPORT_SCOPE_SHORT_LABEL: Record<ExportPhaseScope, string> = {
  all: "全部",
  active: "已排期",
  phase1: "一期",
  phase1_2: "一二期",
  phase2: "二期",
  phase3: "三期",
};

function sanitizeFilename(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim() || "项目";
}

function isEditableElement(target: EventTarget | null): boolean {
  const checkNode = (node: unknown): boolean => {
    if (!(node instanceof HTMLElement)) return false;
    const tag = node.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (node.isContentEditable) return true;
    return Boolean(
      node.closest('[contenteditable="true"], .smm-node-edit-wrap, .smm-richtext-node-edit-wrap, .ql-editor'),
    );
  };
  return checkNode(target) || checkNode(document.activeElement);
}

function formatSavedTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function ScopeStudioWorkspace({
  initialDoc,
  storageKey,
  onExportXlsx,
  initialOverlay,
  buildInternalPlugin,
  loadRemoteState,
  saveRemoteState,
}: ScopeStudioAppProps) {
  const { message, modal } = AntdApp.useApp();
  const store = useScopeStore(initialDoc, storageKey, initialOverlay);
  const {
    doc,
    internalMap,
    canUndo,
    canRedo,
    selected,
    setSelected,
    undo,
    redo,
    updateProject,
    addModule,
    updateModule,
    deleteModule,
    addItem,
    updateItem,
    moveItem,
    deleteItem,
    replaceDocument,
    hydrateRemote,
    syncSavedDoc,
    setItemPhase,
    batchSetPhase,
    setModulePhase,
    setTierPhase,
    updateInternalMeta,
    exportJsonText,
    importExternalJson,
    resetDefault,
    isLocalDraftDirty,
    clearLocalDraftDirty,
  } = store;

  const [view, setView] = useState<"mindmap" | "table">("mindmap");
  const [filters, setFilters] = useState<ScopeFilterState>(DEFAULT_FILTERS);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [exportPhaseScope, setExportPhaseScope] = useState<ExportPhaseScope>("all");
  const [exporting, setExporting] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [remoteStatus, setRemoteStatus] = useState<"checking" | "connected" | "local" | "error">(
    loadRemoteState ? "checking" : "local",
  );
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [savedBaseline, setSavedBaseline] = useState(() => ({ doc, internalMap }));
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mindMapFlushRef = useRef<(() => void) | null>(null);
  const latestStateRef = useRef({ doc, internalMap });
  latestStateRef.current = { doc, internalMap };
  const syncBaselineNextRef = useRef(false);
  const docRevisionRef = useRef<number | undefined>(undefined);
  const metaRevisionRef = useRef<number | undefined>(undefined);
  const loadRemoteRef = useRef(loadRemoteState);
  loadRemoteRef.current = loadRemoteState;
  const saveRemoteRef = useRef(saveRemoteState);
  saveRemoteRef.current = saveRemoteState;

  const remoteMode = remoteStatus === "connected";
  const hasUnsavedChanges =
    !isSameDocument(doc, savedBaseline.doc) ||
    (Boolean(initialOverlay) && !isSameInternalMap(internalMap, savedBaseline.internalMap));

  useEffect(() => {
    if (remoteStatus === "connected" && !hasUnsavedChanges) {
      clearLocalDraftDirty();
    }
  }, [clearLocalDraftDirty, hasUnsavedChanges, remoteStatus]);

  const notify = useCallback(
    (content: string, tone: "success" | "error" | "info" = "info") => {
      if (tone === "success") message.success(content);
      else if (tone === "error") message.error(content);
      else message.info(content);
    },
    [message],
  );

  const internalPlugin = useMemo(() => {
    if (!initialOverlay || !buildInternalPlugin) return undefined;
    return buildInternalPlugin({
      doc,
      internalMap,
      overlay: initialOverlay,
      updateInternalMeta,
      exportPhaseScope,
    });
  }, [buildInternalPlugin, doc, exportPhaseScope, initialOverlay, internalMap, updateInternalMeta]);

  const matchInternalSource = useMemo(() => {
    if (!initialOverlay) return undefined;
    return (itemId: string, source: ReuseSource) => {
      const meta = Object.hasOwn(internalMap, itemId) ? internalMap[itemId] : undefined;
      return meta?.source === source;
    };
  }, [initialOverlay, internalMap]);

  useEffect(() => {
    if (syncBaselineNextRef.current) {
      syncBaselineNextRef.current = false;
      setSavedBaseline({ doc, internalMap });
    }
  }, [doc, internalMap]);

  const syncWithRemote = useCallback(async (isRetry = false) => {
    const loader = loadRemoteRef.current;
    if (!loader) {
      setRemoteStatus("local");
      setRemoteError(null);
      return;
    }
    setRemoteStatus("checking");
    try {
      const res = await loader();
      if (!res) {
        setRemoteStatus("local");
        setRemoteError(null);
        return;
      }
      const snapshot = latestStateRef.current;
      const hasLocalDirty = isRetry
        ? !isSameDocument(snapshot.doc, savedBaseline.doc) ||
          (Boolean(initialOverlay) && !isSameInternalMap(snapshot.internalMap, savedBaseline.internalMap)) ||
          isLocalDraftDirty()
        : isLocalDraftDirty();
      const differsFromRemote =
        !isSameDocument(snapshot.doc, res.doc) ||
        (Boolean(initialOverlay) &&
          res.internalMap !== undefined &&
          !isSameInternalMap(snapshot.internalMap, res.internalMap));
      docRevisionRef.current = res.docRevision;
      metaRevisionRef.current = res.metaRevision;
      setRemoteStatus("connected");
      setRemoteError(null);
      setLastSavedAt(res.updatedAt ?? new Date().toISOString());

      if (hasLocalDirty && differsFromRemote) {
        setSavedBaseline({
          doc: res.doc,
          internalMap: res.internalMap ?? snapshot.internalMap,
        });
        modal.confirm({
          title: "检测到本机有未同步修改",
          content: "是否用服务器最新数据覆盖当前本机草稿？（如刚离线编辑过，建议先保留本机修改或导出备份后再核对保存。）",
          okText: "加载服务器最新",
          cancelText: "保留本机修改",
          onOk: () => {
            syncBaselineNextRef.current = true;
            hydrateRemote(res.doc, res.internalMap);
          },
        });
        return;
      }
      syncBaselineNextRef.current = true;
      hydrateRemote(res.doc, res.internalMap);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "连接服务器失败，当前编辑暂存于本机";
      setRemoteStatus("error");
      setRemoteError(msg);
      notify(msg, "error");
    }
  }, [hydrateRemote, initialOverlay, isLocalDraftDirty, modal, notify, savedBaseline.doc, savedBaseline.internalMap]);

  useEffect(() => {
    void syncWithRemote(false);
    // 仅在首次挂载时探测远端状态
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if ((remoteStatus !== "connected" && remoteStatus !== "error") || !hasUnsavedChanges) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedChanges, remoteStatus]);

  const handleSave = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      mindMapFlushRef.current?.();
      if (document.activeElement instanceof HTMLElement && isEditableElement(document.activeElement)) {
        document.activeElement.blur();
        await new Promise((resolve) => setTimeout(resolve, 24));
      }
      const snapshot = latestStateRef.current;
      const docDirty = !isSameDocument(snapshot.doc, savedBaseline.doc);
      const metaDirty =
        Boolean(initialOverlay) && !isSameInternalMap(snapshot.internalMap, savedBaseline.internalMap);
      const saver = saveRemoteRef.current;
      if (remoteMode && saver) {
        const res = await saver({
          ...snapshot,
          docDirty,
          metaDirty,
          docRevision: docRevisionRef.current,
          metaRevision: metaRevisionRef.current,
          onDocSaved: (revision, updatedAt, savedDoc) => {
            docRevisionRef.current = revision;
            syncSavedDoc(savedDoc);
            setLastSavedAt(updatedAt);
            setSavedBaseline((prev) => ({ ...prev, doc: savedDoc }));
          },
        });
        if (res.docRevision !== undefined) docRevisionRef.current = res.docRevision;
        if (res.metaRevision !== undefined) metaRevisionRef.current = res.metaRevision;
        const finalDoc = res.doc ?? snapshot.doc;
        if (res.doc) syncSavedDoc(res.doc);
        clearLocalDraftDirty();
        setSavedBaseline({ doc: finalDoc, internalMap: snapshot.internalMap });
        setLastSavedAt(res.updatedAt ?? new Date().toISOString());
        notify("已保存至服务器", "success");
        return;
      }
      if (remoteStatus === "error") {
        notify("当前未连接服务器，已暂存至本机草稿，恢复连接后再点重试同步", "info");
      }
      try {
        globalThis.localStorage?.setItem(storageKey, JSON.stringify(snapshot.doc));
        if (initialOverlay) {
          globalThis.localStorage?.setItem(
            storageKey + "_internal_meta",
            JSON.stringify(snapshot.internalMap),
          );
        }
      } catch {
        // 忽略存储限制
      }
      setSavedBaseline(snapshot);
      setLastSavedAt(new Date().toISOString());
      if (remoteStatus !== "error") notify("已保存至本地草稿", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "保存失败", "error");
    } finally {
      setSaving(false);
    }
  }, [clearLocalDraftDirty, initialOverlay, notify, remoteMode, remoteStatus, savedBaseline.doc, savedBaseline.internalMap, saving, storageKey, syncSavedDoc]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === "s") {
        event.preventDefault();
        void handleSave();
        return;
      }
      if (isEditableElement(event.target)) return;

      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          if (canRedo) {
            redo();
            notify("已重做变更");
          }
        } else if (canUndo) {
          undo();
          notify("已撤销上一步变更");
        }
        return;
      }

      if (key === "y") {
        event.preventDefault();
        if (canRedo) {
          redo();
          notify("已重做变更");
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canRedo, canUndo, handleSave, notify, redo, undo]);

  const handleOpenInspector = useCallback(
    (target: SelectedTarget) => {
      setSelected(target);
      setDrawerOpen(true);
    },
    [setSelected],
  );

  const handleExportXlsx = useCallback(async () => {
    mindMapFlushRef.current?.();
    const currentSnapshot = latestStateRef.current;
    if (exporting) return;
    setExporting(true);
    const exportOpts = {
      phaseScope: exportPhaseScope,
      onlyIncluded: exportPhaseScope !== "all",
    };
    const scopeSuffix =
      exportPhaseScope === "all" ? "" : `（${EXPORT_SCOPE_SHORT_LABEL[exportPhaseScope]}）`;
    try {
      if (internalPlugin?.exportXlsx) {
        const filename = await internalPlugin.exportXlsx(currentSnapshot.doc, exportOpts);
        notify(`已导出 ${filename || "评估工作簿 (.xlsx)"}${scopeSuffix}`, "success");
        return;
      }
      if (onExportXlsx) {
        const filename = await onExportXlsx(currentSnapshot.doc, exportOpts);
        notify(`已导出 ${filename || "需求范围清单 (.xlsx)"}${scopeSuffix}`, "success");
        return;
      }
      notify("当前模式未配置工作簿导出能力", "error");
    } catch (error) {
      notify(error instanceof Error ? error.message : "导出工作簿失败", "error");
    } finally {
      setExporting(false);
    }
  }, [exportPhaseScope, exporting, internalPlugin, notify, onExportXlsx]);

  const handleExportJson = useCallback(() => {
    mindMapFlushRef.current?.();
    try {
      const jsonText = exportJsonText();
      const filename = `${sanitizeFilename(doc.project.title)}-范围确认.json`;
      const blob = new Blob([jsonText], { type: "application/json;charset=utf-8" });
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
      notify(`已导出 ${filename}`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "导出 JSON 失败", "error");
    }
  }, [doc.project.title, exportJsonText, notify]);

  const handleImportJson = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const result = importExternalJson(text);
        const parts = [`新增 ${result.addedCount} 项`, `更新 ${result.updatedCount} 项`];
        if (
          "missingEvaluationCount" in result &&
          typeof result.missingEvaluationCount === "number" &&
          result.missingEvaluationCount > 0
        ) {
          parts.push(`待补充评估 ${result.missingEvaluationCount} 项`);
        }
        notify(`范围 JSON 导入完成：${parts.join("，")}`, "success");
      } catch (error) {
        notify(error instanceof Error ? error.message : "范围 JSON 文件格式无效", "error");
      }
    },
    [importExternalJson, notify],
  );

  const handleResetConfirm = useCallback(() => {
    modal.confirm({
      title: "确认恢复默认清单？",
      content: remoteMode
        ? "将重置当前页面编辑态至默认模板（可用 Ctrl/Cmd + Z 撤销），点击「保存」后才会同步至服务器。建议操作前先导出 JSON 留存。"
        : "将重置当前本地草稿至初始模板（可用 Ctrl/Cmd + Z 撤销恢复）。建议操作前先导出 JSON 备份当前修改。",
      okText: "确认重置",
      okType: "danger",
      cancelText: "取消",
      onOk: () => {
        resetDefault();
        setFilters(DEFAULT_FILTERS);
        setDrawerOpen(false);
        notify("已恢复默认需求清单与初始配置", "info");
      },
    });
  }, [modal, notify, remoteMode, resetDefault]);

  const dropdownItems: MenuProps["items"] = [
    {
      key: "export-xlsx",
      icon: <FileExcelOutlined style={{ color: "#2F6F5E" }} />,
      label: `保存为 Excel (.xlsx)（${EXPORT_SCOPE_SHORT_LABEL[exportPhaseScope]}）`,
      disabled: exporting,
      onClick: () => {
        setMenuOpen(false);
        void handleExportXlsx();
      },
    },
    { type: "divider" },
    {
      type: "group",
      label: "Excel 导出范围",
      children: EXPORT_PHASE_SCOPE_OPTIONS.map((opt) => {
        const active = exportPhaseScope === opt.value;
        return {
          key: `export-scope-${opt.value}`,
          label: (
            <span
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                minWidth: 185,
              }}
            >
              <span style={{ fontWeight: active ? 600 : 400, color: active ? "#C85A32" : undefined }}>
                {opt.label}
              </span>
              {active ? <CheckOutlined style={{ color: "#C85A32", fontSize: 12 }} /> : null}
            </span>
          ),
          onClick: () => {
            setExportPhaseScope(opt.value);
            setMenuOpen(false);
            notify(`导出范围已设为：${opt.label}`, "info");
          },
        };
      }),
    },
    { type: "divider" },
    {
      key: "export-json",
      icon: <ExportOutlined />,
      label: "导出范围 JSON",
      onClick: () => {
        setMenuOpen(false);
        handleExportJson();
      },
    },
    {
      key: "import-json",
      icon: <ImportOutlined />,
      label: "导入范围 JSON",
      onClick: () => {
        setMenuOpen(false);
        fileInputRef.current?.click();
      },
    },
    { type: "divider" },
    {
      key: "reset-default",
      icon: <ReloadOutlined />,
      danger: true,
      label: "恢复默认清单",
      onClick: () => {
        setMenuOpen(false);
        handleResetConfirm();
      },
    },
  ];

  return (
    <Layout className={view === "mindmap" ? "h-dvh overflow-hidden" : "min-h-dvh"}>
      <Layout.Header className="sticky top-0 z-40 flex h-auto! flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[#E6E0D6] bg-[#FDFBF7]! px-3! py-1.5! leading-normal! md:h-14! md:flex-nowrap md:px-5! md:py-0!">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-1.5 md:gap-2">
          <span
            aria-hidden="true"
            style={{
              width: 26,
              height: 26,
              borderRadius: 6,
              backgroundColor: "#C85A32",
              color: "#FFFFFF",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 13,
              fontWeight: 700,
              flexShrink: 0,
              boxShadow: "0 2px 6px rgba(200, 90, 50, 0.25)",
            }}
          >
            S
          </span>
          <Tooltip title="点击编辑项目信息">
            <Button
              type="text"
              className="inline-flex! h-auto! max-w-[160px] min-w-0 items-center px-1.5! py-0.5! md:max-w-none"
              onClick={() => handleOpenInspector({ kind: "project" })}
            >
              <Typography.Text strong ellipsis style={{ fontSize: 15 }}>
                {doc.project.title}
              </Typography.Text>
            </Button>
          </Tooltip>
          <Tag className="hidden md:inline-flex" variant="filled" style={{ marginInlineEnd: 0, flexShrink: 0 }}>
            {doc.project.version}
          </Tag>
          {internalPlugin?.modeBadgeLabel ? (
            <Tag
              className="hidden md:inline-flex"
              color="#C85A32"
              variant="solid"
              icon={<LockOutlined />}
              style={{ marginInlineEnd: 0, flexShrink: 0 }}
            >
              {internalPlugin.modeBadgeLabel}
            </Tag>
          ) : null}
        </div>

        <div className="order-3 flex w-full justify-center md:order-2 md:w-auto md:shrink-0">
          <Segmented
            value={view}
            onChange={(val) => {
              mindMapFlushRef.current?.();
              setView(val as "mindmap" | "table");
            }}
            options={[
              { label: "思维导图", value: "mindmap", icon: <ApartmentOutlined /> },
              { label: "需求清单表", value: "table", icon: <TableOutlined /> },
            ]}
          />
        </div>

        <div className="order-2 flex shrink-0 items-center justify-end gap-1.5 md:order-3 md:min-w-0 md:flex-1 md:gap-2">
          {internalPlugin?.renderHeaderStats ? (
            <div className="hidden xl:inline-flex" style={{ flexShrink: 0 }}>
              {internalPlugin.renderHeaderStats(doc)}
            </div>
          ) : null}

          <Space.Compact size="middle">
            <Tooltip title="撤销 (Ctrl/Cmd + Z)" placement="bottom">
              <Button
                icon={<UndoOutlined />}
                disabled={!canUndo}
                aria-label="撤销"
                onClick={() => {
                  undo();
                  notify("已撤销上一步变更");
                }}
              />
            </Tooltip>
            <Tooltip title="重做 (Ctrl/Cmd + Shift + Z)" placement="bottom">
              <Button
                icon={<RedoOutlined />}
                disabled={!canRedo}
                aria-label="重做"
                onClick={() => {
                  redo();
                  notify("已重做变更");
                }}
              />
            </Tooltip>
          </Space.Compact>

          <Space.Compact size="middle">
            <Tooltip
              title={
                hasUnsavedChanges
                  ? `有未保存修改，点击保存${remoteMode ? "到服务器" : "到本地"} (Ctrl/Cmd + S)`
                  : lastSavedAt
                    ? `${remoteMode ? "已同步服务器" : "已保存本地"} · ${formatSavedTime(lastSavedAt)} (Ctrl/Cmd + S)`
                    : "保存当前方案 (Ctrl/Cmd + S)"
              }
              placement="bottomRight"
            >
              <Button
                type="primary"
                icon={<SaveOutlined />}
                loading={saving}
                onClick={() => void handleSave()}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span>{saving ? "保存中" : "保存"}</span>
                  {hasUnsavedChanges && !saving ? (
                    <span
                      aria-label="有未保存更改"
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: "50%",
                        backgroundColor: "#FDE68A",
                        display: "inline-block",
                      }}
                    />
                  ) : null}
                </span>
              </Button>
            </Tooltip>
            <Dropdown
              open={menuOpen}
              onOpenChange={setMenuOpen}
              menu={{ items: dropdownItems }}
              trigger={["click"]}
              placement="bottomRight"
            >
              <Button icon={<DownOutlined />} aria-label="保存为 Excel 与更多操作" />
            </Dropdown>
          </Space.Compact>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportJson(file);
              e.target.value = "";
            }}
          />
        </div>
      </Layout.Header>

      {remoteStatus === "error" ? (
        <div className="z-30 flex flex-wrap items-center justify-between gap-2 border-b border-[#F3C6BD] bg-[#FFF2F0] px-3 py-1.5 text-[12px] text-[#9F2D1D] md:px-5">
          <span>
            连接服务器同步失败（{remoteError || "网络异常"}），当前修改仅暂存本机，请勿关闭页面并点击重试同步。
          </span>
          <Button size="small" type="primary" danger onClick={() => void syncWithRemote(true)}>
            重试连接
          </Button>
        </div>
      ) : null}

      {view === "mindmap" ? (
        <Layout.Content className="relative min-h-0 w-full flex-1 overflow-hidden">
          <SimpleMindMapView
            doc={doc}
            selected={selected}
            onSelect={setSelected}
            onOpenInspector={handleOpenInspector}
            onReplaceDocument={replaceDocument}
            onSetItemPhase={setItemPhase}
            onSetModulePhase={setModulePhase}
            onSetTierPhase={setTierPhase}
            drawerOpen={drawerOpen}
            internalPlugin={internalPlugin}
            onNotify={notify}
            registerFlush={(fn) => {
              mindMapFlushRef.current = fn;
            }}
          />
        </Layout.Content>
      ) : (
        <Layout.Content className="min-h-0 flex-1 px-3 pt-4 pb-10 md:px-6 md:pt-5 md:pb-11">
          <div style={{ maxWidth: 1360, margin: "0 auto" }}>
            <RequirementTableView
              doc={doc}
              filters={filters}
              onFiltersChange={setFilters}
              selected={selected}
              onOpenInspector={handleOpenInspector}
              onSetItemPhase={setItemPhase}
              onBatchSetPhase={batchSetPhase}
              onAddModule={addModule}
              onAddItem={addItem}
              matchInternalSource={matchInternalSource}
              internalPlugin={internalPlugin}
              onNotify={notify}
            />
          </div>
        </Layout.Content>
      )}

      <DetailDrawer
        open={drawerOpen}
        doc={doc}
        selected={selected}
        onClose={() => setDrawerOpen(false)}
        onSelect={setSelected}
        onUpdateProject={updateProject}
        onAddModule={addModule}
        onUpdateModule={updateModule}
        onDeleteModule={deleteModule}
        onAddItem={addItem}
        onUpdateItem={updateItem}
        onMoveItem={moveItem}
        onDeleteItem={deleteItem}
        onSetItemPhase={setItemPhase}
        onSetModulePhase={setModulePhase}
        onSetTierPhase={setTierPhase}
        internalPlugin={internalPlugin}
        onNotify={notify}
      />
    </Layout>
  );
}

export function ScopeStudioApp(props: ScopeStudioAppProps) {
  return (
    <ConfigProvider theme={ATELIER_ANTD_THEME} locale={zhCN}>
      <AntdApp message={{ top: 64, maxCount: 2 }}>
        <ScopeStudioWorkspace {...props} />
      </AntdApp>
    </ConfigProvider>
  );
}
