import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  AimOutlined,
  BranchesOutlined,
  CloseOutlined,
  CompressOutlined,
  DownloadOutlined,
  EditOutlined,
  ExpandOutlined,
  FileImageOutlined,
  FileTextOutlined,
  FullscreenOutlined,
  MoreOutlined,
  PlusOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from "@ant-design/icons";
import { Button, Card, ConfigProvider, Dropdown, Segmented, Select, Space, Tooltip, type MenuProps } from "antd";
import MindMap, {
  type MindMapMiniMapResult,
  type MindMapNode,
  type MindMapNodeData,
} from "simple-mind-map";
import Drag from "simple-mind-map/src/plugins/Drag.js";
import Export from "simple-mind-map/src/plugins/Export.js";
import ExportXMind from "simple-mind-map/src/plugins/ExportXMind.js";
import KeyboardNavigation from "simple-mind-map/src/plugins/KeyboardNavigation.js";
import MiniMap from "simple-mind-map/src/plugins/MiniMap.js";
import {
  ATELIER_MINDMAP_THEME,
  ATELIER_THEME_NAME,
  buildItemTags,
  buildModuleSummaryTag,
  computeDocFingerprint,
  docToMindMapTree,
  mindMapTreeToDoc,
} from "../lib/mindmapBridge";
import {
  PHASE_META,
  PHASE_ORDER,
  formatModulePhaseSummary,
  matchesPhaseFilter,
  summarizePhases,
} from "../lib/phases";
import type { SelectedTarget } from "../lib/store";
import type {
  InternalPlugin,
  MindMapPhaseFilter,
  PhaseId,
  RequirementItem,
  ScopeDocument,
  TierId,
} from "../types/scope";

export interface SimpleMindMapViewProps {
  doc: ScopeDocument;
  selected: SelectedTarget;
  onSelect: (target: SelectedTarget) => void;
  onOpenInspector: (target: SelectedTarget) => void;
  onReplaceDocument: (nextDoc: ScopeDocument) => void;
  onSetItemPhase: (itemId: string, phase: PhaseId) => void;
  onSetModulePhase: (moduleId: string, phase: PhaseId) => void;
  onSetTierPhase: (tierId: TierId, phase: PhaseId) => void;
  drawerOpen?: boolean;
  internalPlugin?: InternalPlugin;
  onNotify?: (message: string, tone?: "success" | "error" | "info") => void;
  registerFlush?: (fn: (() => void) | null) => void;
}

type LayoutMode =
  | "logicalStructure"
  | "mindMap"
  | "catalogOrganization"
  | "organizationStructure";

type ExpandMode = "core" | "all" | "modules";

interface TagRenderRef {
  node?: {
    findOne?: (selector: string) => { fill?: (style: { color: string }) => void } | null;
  };
}

let mindMapStaticReady = false;

function ensureMindMapRegistered(): void {
  if (mindMapStaticReady) return;
  const plugins = [Drag, MiniMap, Export, ExportXMind, KeyboardNavigation];
  for (const plugin of plugins) {
    if (MindMap.hasPlugin(plugin) === -1) {
      MindMap.usePlugin(plugin);
    }
  }
  MindMap.defineTheme(ATELIER_THEME_NAME, ATELIER_MINDMAP_THEME);
  mindMapStaticReady = true;
}

function resolveTargetFromUid(uid: string | undefined, doc: ScopeDocument): SelectedTarget {
  if (!uid) return null;
  if (uid === "root") return { kind: "project" };
  if (doc.tiers.some((tier) => tier.id === uid)) {
    return { kind: "tier", tierId: uid as TierId };
  }
  if (doc.modules.some((mod) => mod.id === uid)) {
    return { kind: "module", moduleId: uid };
  }
  if (doc.modules.some((mod) => mod.items.some((item) => item.id === uid))) {
    return { kind: "item", itemId: uid };
  }
  return null;
}

function targetToUid(target: SelectedTarget): string | null {
  if (!target) return null;
  if (target.kind === "project") return "root";
  if (target.kind === "tier") return target.tierId;
  if (target.kind === "module") return target.moduleId;
  return target.itemId;
}

function collectExpandMap(node: MindMapNodeData | null | undefined): Map<string, boolean> {
  const map = new Map<string, boolean>();
  if (!node) return map;
  const walkTree = (current: MindMapNodeData) => {
    const uid = typeof current.data?.uid === "string" ? current.data.uid : "";
    if (uid && typeof current.data?.expand === "boolean") {
      map.set(uid, current.data.expand);
    }
    current.children?.forEach(walkTree);
  };
  walkTree(node);
  return map;
}

function applyExpandMap(node: MindMapNodeData, map: Map<string, boolean>, isRoot = true): void {
  const uid = typeof node.data?.uid === "string" ? node.data.uid : "";
  if (isRoot) {
    node.data.expand = true;
  } else if (uid && map.has(uid)) {
    node.data.expand = map.get(uid);
  }
  node.children?.forEach((child) => applyExpandMap(child, map, false));
}

function sanitizeExportName(title: string): string {
  return title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim() || "需求范围导图";
}

function applyTagTextColors(node: MindMapNode): void {
  const tags = node.getData("tag");
  const tagNodes = (node as unknown as { _tagData?: TagRenderRef[] })._tagData;
  if (!Array.isArray(tags) || !Array.isArray(tagNodes)) return;
  tagNodes.forEach((entry, index) => {
    const meta = tags[index];
    if (
      typeof meta === "object" &&
      meta !== null &&
      "style" in meta &&
      typeof meta.style?.color === "string" &&
      meta.style.color
    ) {
      entry.node?.findOne?.("text")?.fill?.({ color: meta.style.color });
    }
  });
}

function markActiveInTree(node: MindMapNodeData, targetUid: string): void {
  const uid = typeof node.data?.uid === "string" ? node.data.uid : "";
  if (uid === targetUid) {
    node.data.isActive = true;
  }
  node.children?.forEach((child) => markActiveInTree(child, targetUid));
}

const LAYOUT_OPTIONS: Array<{ value: LayoutMode; label: string }> = [
  { value: "mindMap", label: "双向思维导图" },
  { value: "logicalStructure", label: "逻辑结构图" },
  { value: "catalogOrganization", label: "目录组织图" },
  { value: "organizationStructure", label: "组织架构图" },
];

const POPOVER_WIDTH = 304;
const DEFAULT_POPOVER_HEIGHT = 78;

const POPOVER_PHASE_STYLE: Record<
  PhaseId,
  { label: string; keyHint: string; activeBg: string; dotColor: string }
> = {
  phase1: { label: "一期", keyHint: "1", activeBg: "#C85A32", dotColor: "#E4744D" },
  phase2: { label: "二期", keyHint: "2", activeBg: "#2F6F5E", dotColor: "#469B84" },
  phase3: { label: "三期", keyHint: "3", activeBg: "#8A6D4B", dotColor: "#B8956A" },
  none: { label: "暂不做", keyHint: "0", activeBg: "#5E5850", dotColor: "#8F887E" },
};

const KEY_TO_PHASE: Record<string, PhaseId> = {
  "1": "phase1",
  "2": "phase2",
  "3": "phase3",
  "0": "none",
};

interface AnchorPopoverPosition {
  left: number;
  top: number;
  arrowLeft: number;
  placement: "top" | "bottom";
  compact?: boolean;
}

interface TargetDisplayMeta {
  kind: "tier" | "module" | "item";
  label: string;
  badgeText: string;
  shortTitle: string;
  menuTitle: string;
  activePhase: PhaseId | null;
}

interface ContextMenuState {
  x: number;
  y: number;
  nodeUid: string;
  target: SelectedTarget;
  title: string;
  activePhase: PhaseId | null;
  canAddSibling: boolean;
}

function getUniformPhase(items: RequirementItem[]): PhaseId | null {
  if (items.length === 0) return null;
  const first = items[0].phase;
  return items.every((item) => item.phase === first) ? first : null;
}

function resolveTargetMeta(target: SelectedTarget, doc: ScopeDocument): TargetDisplayMeta | null {
  if (!target || target.kind === "project") return null;
  if (target.kind === "item") {
    for (const mod of doc.modules) {
      const item = mod.items.find((entry) => entry.id === target.itemId);
      if (item) {
        const text = `${item.code} ${item.title}`;
        return {
          kind: "item",
          label: text,
          badgeText: "单条",
          shortTitle: text,
          menuTitle: text,
          activePhase: item.phase,
        };
      }
    }
    return null;
  }
  if (target.kind === "module") {
    const mod = doc.modules.find((entry) => entry.id === target.moduleId);
    if (!mod) return null;
    const prefix = mod.code ? `${mod.code} ` : "";
    const shortTitle = `${prefix}${mod.title}`;
    return {
      kind: "module",
      label: `${shortTitle}（整组 ${mod.items.length} 项）`,
      badgeText: `整组 ${mod.items.length} 项`,
      shortTitle,
      menuTitle: `${shortTitle} · 整组设期数`,
      activePhase: getUniformPhase(mod.items),
    };
  }
  const tier = doc.tiers.find((entry) => entry.id === target.tierId);
  if (!tier) return null;
  const tierItems = doc.modules
    .filter((mod) => mod.tierId === tier.id)
    .flatMap((mod) => mod.items);
  const shortTitle = `${tier.code} ${tier.name}`;
  return {
    kind: "tier",
    label: `${shortTitle}（整组 ${tierItems.length} 项）`,
    badgeText: `整组 ${tierItems.length} 项`,
    shortTitle,
    menuTitle: `${shortTitle} · 整组设期数`,
    activePhase: getUniformPhase(tierItems),
  };
}

function isShortcutBlockedByEditableOrModal(target: EventTarget | null): boolean {
  const checkNode = (node: unknown): boolean => {
    if (!(node instanceof HTMLElement)) return false;
    const tag = node.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (node.isContentEditable) return true;
    return Boolean(
      node.closest(
        'input, textarea, select, [contenteditable="true"], .smm-node-edit-wrap, .smm-richtext-node-edit-wrap, .ql-editor, .ant-modal-wrap, .ant-select-dropdown',
      ),
    );
  };
  if (checkNode(target) || checkNode(document.activeElement)) return true;
  return Array.from(document.querySelectorAll(".ant-modal-wrap")).some(
    (el) => el instanceof HTMLElement && window.getComputedStyle(el).display !== "none",
  );
}

const MINI_MAP_WIDTH = 150;
const MINI_MAP_HEIGHT = 95;
const DEFAULT_FIT_PADDING = 66;

interface MindMapTextEdit {
  isShowTextEdit?: () => boolean;
  hideEditTextBox?: () => void;
}

function getTextEdit(instance: MindMap): MindMapTextEdit | undefined {
  return (instance.renderer as unknown as { textEdit?: MindMapTextEdit }).textEdit;
}

function readFirstTagText(node: MindMapNode): string {
  const tags = node.getData("tag");
  if (!Array.isArray(tags) || tags.length === 0) return "";
  const first = tags[0];
  if (typeof first === "string") return first;
  if (typeof first === "object" && first !== null && "text" in first) {
    return String((first as { text?: unknown }).text ?? "");
  }
  return "";
}

export function SimpleMindMapView({
  doc,
  selected,
  onSelect,
  onOpenInspector,
  onReplaceDocument,
  onSetItemPhase,
  onSetModulePhase,
  onSetTierPhase,
  drawerOpen = false,
  internalPlugin,
  onNotify,
  registerFlush,
}: SimpleMindMapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const mindMapRef = useRef<MindMap | null>(null);

  const docRef = useRef(doc);
  docRef.current = doc;
  const internalPluginRef = useRef(internalPlugin);
  internalPluginRef.current = internalPlugin;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onOpenInspectorRef = useRef(onOpenInspector);
  onOpenInspectorRef.current = onOpenInspector;
  const onReplaceDocumentRef = useRef(onReplaceDocument);
  onReplaceDocumentRef.current = onReplaceDocument;
  const onSetItemPhaseRef = useRef(onSetItemPhase);
  onSetItemPhaseRef.current = onSetItemPhase;
  const onSetModulePhaseRef = useRef(onSetModulePhase);
  onSetModulePhaseRef.current = onSetModulePhase;
  const onSetTierPhaseRef = useRef(onSetTierPhase);
  onSetTierPhaseRef.current = onSetTierPhase;
  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const [phaseFilter, setPhaseFilter] = useState<MindMapPhaseFilter>("phase1_2_3");
  const phaseFilterRef = useRef<MindMapPhaseFilter>(phaseFilter);
  phaseFilterRef.current = phaseFilter;

  const phaseSummary = useMemo(() => summarizePhases(doc), [doc]);

  useEffect(() => {
    if (phaseFilter === "none" && phaseSummary.none === 0) {
      setPhaseFilter("phase1_2_3");
    }
  }, [phaseFilter, phaseSummary.none]);

  const expandModeRef = useRef<ExpandMode>("core");
  const syncLockRef = useRef(false);
  const preservingActiveRef = useRef(false);
  const syncUnlockTimerRef = useRef<number | null>(null);
  const dataChangeTimerRef = useRef<number | null>(null);
  const lastSyncedFingerprintRef = useRef<string>(
    computeDocFingerprint(doc, internalPlugin, phaseFilter),
  );
  const lastEmittedUidRef = useRef<string | null>(targetToUid(selected));
  const miniMapOpenRef = useRef(false);
  const miniMapRafRef = useRef<number | null>(null);
  const anchorRafRef = useRef<number | null>(null);
  const actionTimerRef = useRef<number | null>(null);
  const pendingFitOnRenderRef = useRef(false);

  const [layout, setLayout] = useState<LayoutMode>("mindMap");
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [activeTarget, setActiveTarget] = useState<SelectedTarget>(selected);
  const activeTargetRef = useRef<SelectedTarget>(selected);
  activeTargetRef.current = activeTarget;
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const contextMenuStateRef = useRef<ContextMenuState | null>(null);
  contextMenuStateRef.current = contextMenu;
  const [isEditingText, setIsEditingText] = useState<boolean>(false);
  const isEditingTextRef = useRef<boolean>(false);
  isEditingTextRef.current = isEditingText;
  const [isDraggingNode, setIsDraggingNode] = useState<boolean>(false);
  const isDraggingRef = useRef<boolean>(false);
  isDraggingRef.current = isDraggingNode;
  const [anchorPos, setAnchorPos] = useState<AnchorPopoverPosition | null>(null);
  const [hasActiveNode, setHasActiveNode] = useState<boolean>(Boolean(selected));
  const [canAddSibling, setCanAddSibling] = useState<boolean>(
    Boolean(selected && selected.kind !== "project"),
  );
  const [exporting, setExporting] = useState<boolean>(false);
  const [miniMapOpen, setMiniMapOpen] = useState<boolean>(false);
  const [miniMapData, setMiniMapData] = useState<MindMapMiniMapResult | null>(null);
  const [miniMapViewBox, setMiniMapViewBox] = useState<MindMapMiniMapResult["viewBoxStyle"] | null>(
    null,
  );

  const updateAnchorPosition = useCallback(() => {
    if (anchorRafRef.current !== null) return;
    anchorRafRef.current = window.requestAnimationFrame(() => {
      anchorRafRef.current = null;
      const target = activeTargetRef.current;
      const instance = mindMapRef.current;
      const container = containerRef.current;
      if (
        !target ||
        target.kind === "project" ||
        !instance ||
        !container ||
        !container.isConnected ||
        contextMenuStateRef.current ||
        drawerOpenRef.current ||
        isEditingTextRef.current ||
        isDraggingRef.current
      ) {
        setAnchorPos(null);
        return;
      }

      const uid = targetToUid(target);
      if (!uid) {
        setAnchorPos(null);
        return;
      }

      const node = instance.renderer.findNodeByUid(uid) as
        | (MindMapNode & {
            getRectInSvg?: () => {
              left: number;
              right: number;
              top: number;
              bottom: number;
              width: number;
              height: number;
            };
          })
        | null;
      const nodeRect = node?.getRectInSvg?.();
      const containerWidth = container.clientWidth;
      const containerHeight = container.clientHeight;
      if (containerWidth > 0 && containerWidth < 640) {
        setAnchorPos({ left: 12, top: 0, arrowLeft: 0, placement: "bottom", compact: true });
        return;
      }
      if (
        !nodeRect ||
        containerWidth <= 0 ||
        containerHeight <= 0 ||
        !Number.isFinite(nodeRect.left) ||
        !Number.isFinite(nodeRect.right) ||
        !Number.isFinite(nodeRect.top) ||
        !Number.isFinite(nodeRect.bottom) ||
        nodeRect.right < 0 ||
        nodeRect.left > containerWidth ||
        nodeRect.bottom < 0 ||
        nodeRect.top > containerHeight
      ) {
        setAnchorPos(null);
        return;
      }

      const popWidth = Math.min(POPOVER_WIDTH, Math.max(200, containerWidth - 24));
      const popHeight = popoverRef.current?.offsetHeight || DEFAULT_POPOVER_HEIGHT;
      const centerX = (nodeRect.left + nodeRect.right) / 2;
      const maxLeft = Math.max(12, containerWidth - popWidth - 12);
      const left = Math.max(12, Math.min(centerX - popWidth / 2, maxLeft));
      const arrowLeft = Math.max(18, Math.min(centerX - left, popWidth - 18));

      const topCandidate = nodeRect.top - popHeight - 12;
      const placement: "top" | "bottom" = topCandidate >= 62 ? "top" : "bottom";
      const top =
        placement === "top"
          ? topCandidate
          : Math.max(12, Math.min(containerHeight - popHeight - 12, nodeRect.bottom + 12));

      setAnchorPos({ left, top, arrowLeft, placement });
    });
  }, []);

  const applyTargetPhase = useCallback((target: SelectedTarget, phase: PhaseId) => {
    if (!target || target.kind === "project") return;
    if (target.kind === "item") {
      onSetItemPhaseRef.current(target.itemId, phase);
    } else if (target.kind === "module") {
      onSetModulePhaseRef.current(target.moduleId, phase);
    } else {
      onSetTierPhaseRef.current(target.tierId, phase);
    }
    const prefix = target.kind === "item" ? "已设为 " : "整组已设为 ";
    onNotifyRef.current?.(`${prefix}${PHASE_META[phase].label}`, "success");
  }, []);

  const scheduleMiniMapRefresh = useCallback(() => {
    if (!miniMapOpenRef.current) return;
    if (miniMapRafRef.current !== null) return;
    miniMapRafRef.current = window.requestAnimationFrame(() => {
      miniMapRafRef.current = null;
      const instance = mindMapRef.current;
      const container = containerRef.current;
      if (
        !instance ||
        !miniMapOpenRef.current ||
        !instance.renderer.root ||
        !container?.isConnected ||
        container.clientWidth <= 0
      ) {
        return;
      }
      try {
        const result = instance.miniMap?.calculationMiniMap(MINI_MAP_WIDTH, MINI_MAP_HEIGHT);
        if (result) {
          setMiniMapData(result);
          setMiniMapViewBox(result.viewBoxStyle);
        }
      } catch {
        // 容器过渡尺寸无效时静默跳过当前帧缩略图刷新
      }
    });
  }, []);

  const safeFit = useCallback((targetInstance?: MindMap | null) => {
    const instance = targetInstance ?? mindMapRef.current;
    const container = containerRef.current;
    if (
      !instance ||
      mindMapRef.current !== instance ||
      !container ||
      !container.isConnected ||
      container.clientWidth <= 0 ||
      container.clientHeight <= 0 ||
      !instance.renderer.root
    ) {
      return;
    }
    try {
      const padding = Math.max(
        16,
        Math.min(
          DEFAULT_FIT_PADDING,
          Math.floor(Math.min(container.clientWidth, container.clientHeight) / 4),
        ),
      );
      (instance as unknown as { getElRectInfo?: () => void }).getElRectInfo?.();
      instance.view.fit(undefined, false, padding);
      const nextScale = instance.view?.scale;
      if (typeof nextScale === "number" && Number.isFinite(nextScale)) {
        setZoomPercent(Math.round(nextScale * 100));
      }
    } catch {
      // 忽略容器卸载或过渡帧中的 SVG 度量异常
    }
  }, []);

  const restoreActiveNodeIfNeeded = useCallback((instance: MindMap) => {
    const preserveUid = targetToUid(activeTargetRef.current);
    if (!preserveUid || !resolveTargetFromUid(preserveUid, docRef.current)) return;
    if (instance.renderer.activeNodeList.length > 0) return;
    const node = instance.renderer.findNodeByUid(preserveUid) as
      | (MindMapNode & { active?: () => void })
      | null;
    if (!node) return;
    const prevSyncLock = syncLockRef.current;
    syncLockRef.current = true;
    try {
      node.active?.();
    } finally {
      syncLockRef.current = prevSyncLock;
    }
  }, []);

  const schedulePostActionFit = useCallback(
    (delay = 60) => {
      if (actionTimerRef.current !== null) {
        window.clearTimeout(actionTimerRef.current);
      }
      actionTimerRef.current = window.setTimeout(() => {
        actionTimerRef.current = null;
        pendingFitOnRenderRef.current = false;
        safeFit();
        scheduleMiniMapRefresh();
        updateAnchorPosition();
      }, delay);
    },
    [safeFit, scheduleMiniMapRefresh, updateAnchorPosition],
  );

  const flushMindMapDataChange = useCallback((): ScopeDocument | null => {
    if (dataChangeTimerRef.current !== null) {
      window.clearTimeout(dataChangeTimerRef.current);
      dataChangeTimerRef.current = null;
    }
    const instance = mindMapRef.current;
    if (!instance || syncLockRef.current) return null;
    const rawTree = instance.getData();
    if (!rawTree) return null;

    const nextDoc = mindMapTreeToDoc(rawTree, docRef.current);
    const currentFilter = phaseFilterRef.current;
    const nextFp = computeDocFingerprint(nextDoc, internalPluginRef.current, currentFilter);
    const currentFp = computeDocFingerprint(docRef.current, internalPluginRef.current, currentFilter);
    if (nextFp === currentFp) return docRef.current;

    lastSyncedFingerprintRef.current = nextFp;
    docRef.current = nextDoc;
    onReplaceDocumentRef.current(nextDoc);

    const prevSyncLock = syncLockRef.current;
    syncLockRef.current = true;
    try {
      const textEditing = Boolean(getTextEdit(instance)?.isShowTextEdit?.());
      for (const mod of nextDoc.modules) {
        const modNode = instance.renderer.findNodeByUid(mod.id);
        if (modNode) {
          const summaryText =
            formatModulePhaseSummary(mod.items, currentFilter) ||
            (mod.items.length > 0 ? "暂不做" : "0 项");
          if (readFirstTagText(modNode) !== summaryText) {
            const isMuted =
              currentFilter !== "phase1_2_3" &&
              !mod.items.some((item) => matchesPhaseFilter(item.phase, currentFilter));
            instance.execCommand("SET_NODE_TAG", modNode, [
              buildModuleSummaryTag(summaryText, currentFilter, isMuted),
            ]);
          }
        }
        if (!textEditing) {
          for (const item of mod.items) {
            const itemNode = instance.renderer.findNodeByUid(item.id);
            if (itemNode && !readFirstTagText(itemNode)) {
              instance.execCommand(
                "SET_NODE_TAG",
                itemNode,
                buildItemTags(item, currentFilter, internalPluginRef.current?.getNodeTags),
              );
            }
          }
        }
      }
    } finally {
      syncLockRef.current = prevSyncLock;
    }

    return nextDoc;
  }, []);

  useEffect(() => {
    miniMapOpenRef.current = miniMapOpen;
    if (miniMapOpen) {
      scheduleMiniMapRefresh();
    }
  }, [miniMapOpen, scheduleMiniMapRefresh]);

  useEffect(() => {
    if (!miniMapOpen) return;
    const onWindowMouseMove = (event: MouseEvent) => {
      const miniMap = mindMapRef.current?.miniMap;
      if (!miniMap) return;
      miniMap.onMousemove(event);
      miniMap.onViewBoxMousemove(event);
    };
    const onWindowMouseUp = () => {
      mindMapRef.current?.miniMap?.onMouseup();
    };
    window.addEventListener("mousemove", onWindowMouseMove);
    window.addEventListener("mouseup", onWindowMouseUp);
    return () => {
      window.removeEventListener("mousemove", onWindowMouseMove);
      window.removeEventListener("mouseup", onWindowMouseUp);
    };
  }, [miniMapOpen]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let resizeTimer: number | null = null;
    let initFitRafId: number | null = null;
    let pendingFitRafId: number | null = null;
    let initialFitted = false;

    const handleWindowKeyDown = (event: KeyboardEvent) => {
      const instance = mindMapRef.current;
      if (event.key === "Escape") {
        const textEdit = instance ? getTextEdit(instance) : undefined;
        if (textEdit?.isShowTextEdit?.()) {
          event.preventDefault();
          event.stopPropagation();
          textEdit.hideEditTextBox?.();
          setContextMenu(null);
          return;
        }
        if (contextMenuStateRef.current) {
          event.preventDefault();
          setContextMenu(null);
        }
        return;
      }

      if (
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
      ) {
        return;
      }
      const nextPhase = KEY_TO_PHASE[event.key];
      if (!nextPhase || drawerOpenRef.current) return;
      if (instance && getTextEdit(instance)?.isShowTextEdit?.()) return;
      if (isShortcutBlockedByEditableOrModal(event.target)) return;

      const target = activeTargetRef.current;
      if (!target || target.kind === "project") return;
      event.preventDefault();
      setContextMenu(null);
      applyTargetPhase(target, nextPhase);
    };
    window.addEventListener("keydown", handleWindowKeyDown, true);

    const handleWindowMouseDown = (event: MouseEvent) => {
      if (!contextMenuStateRef.current) return;
      const menuEl = contextMenuRef.current;
      if (menuEl && event.target instanceof Node && menuEl.contains(event.target)) return;
      setContextMenu(null);
    };
    window.addEventListener("mousedown", handleWindowMouseDown);

    const initInstance = () => {
      if (disposed || mindMapRef.current) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      ensureMindMapRegistered();
      const initialTree = docToMindMapTree(docRef.current, {
        expandMode: expandModeRef.current,
        phaseFilter: phaseFilterRef.current,
        getItemTags: internalPluginRef.current?.getNodeTags,
      });
      lastSyncedFingerprintRef.current = computeDocFingerprint(
        docRef.current,
        internalPluginRef.current,
        phaseFilterRef.current,
      );

      const instance = new MindMap({
        el: container,
        data: initialTree,
        layout: "mindMap",
        theme: ATELIER_THEME_NAME,
        fit: false,
        fitPadding: DEFAULT_FIT_PADDING,
        minZoomRatio: 25,
        maxZoomRatio: 250,
        errorHandler: () => {},
        isShowExpandNum: true,
        alwaysShowExpandBtn: false,
        enableAutoEnterTextEditWhenKeydown: false,
        mousewheelAction: "zoom",
        selectTextOnEnterEditText: true,
      });

      const handleNodeLayoutEnd = (node: MindMapNode) => {
        applyTagTextColors(node);
      };

      const handleNodeActive = (node: MindMapNode | null, activeNodeList: MindMapNode[]) => {
        const activeNode = activeNodeList?.[0] ?? node ?? null;
        if (!activeNode && preservingActiveRef.current && activeTargetRef.current) {
          const prevUid = targetToUid(activeTargetRef.current);
          if (prevUid && resolveTargetFromUid(prevUid, docRef.current)) {
            return;
          }
        }
        setHasActiveNode(Boolean(activeNode));
        setCanAddSibling(Boolean(activeNode && !activeNode.isRoot));
        const uid = activeNode ? String(activeNode.getData("uid") ?? activeNode.uid ?? "") : "";
        const target = resolveTargetFromUid(uid, docRef.current);
        lastEmittedUidRef.current = targetToUid(target);
        activeTargetRef.current = target;
        setActiveTarget(target);
        onSelectRef.current(target);
        setContextMenu((prev) => {
          if (!prev) return null;
          if (!activeNode || (prev.nodeUid && uid !== prev.nodeUid)) return null;
          return prev;
        });
        if (!target || target.kind === "project") {
          setAnchorPos(null);
        } else {
          updateAnchorPosition();
        }
      };

      const handleNodeContextMenu = (event: MouseEvent, node: MindMapNode) => {
        event?.preventDefault?.();
        const uid = String(node.getData("uid") ?? node.uid ?? "");
        let target = resolveTargetFromUid(uid, docRef.current);
        if (!target && uid) {
          const syncedDoc = flushMindMapDataChange();
          if (syncedDoc) {
            target = resolveTargetFromUid(uid, syncedDoc);
          }
        }
        lastEmittedUidRef.current = targetToUid(target);
        activeTargetRef.current = target;
        setHasActiveNode(true);
        setCanAddSibling(!node.isRoot);
        setActiveTarget(target);
        onSelectRef.current(target);

        const rect = container.getBoundingClientRect();
        const canSetPhase = Boolean(target && target.kind !== "project");
        const menuWidth = 220;
        const menuHeight = canSetPhase ? 296 : 160;
        const rawX = (event?.clientX ?? rect.left + rect.width / 2) - rect.left;
        const rawY = (event?.clientY ?? rect.top + rect.height / 2) - rect.top;
        const x = Math.max(8, Math.min(rawX, Math.max(8, rect.width - menuWidth - 8)));
        const y = Math.max(8, Math.min(rawY, Math.max(8, rect.height - menuHeight - 8)));
        const meta = resolveTargetMeta(target, docRef.current);
        const fallbackTitle =
          target?.kind === "project"
            ? docRef.current.project.title
            : String(node.getData("text") ?? "").replace(/<[^>]+>/g, " ").trim() || "当前节点";
        setContextMenu({
          x,
          y,
          nodeUid: uid,
          target,
          title: meta?.menuTitle ?? fallbackTitle,
          activePhase: meta?.activePhase ?? null,
          canAddSibling: !node.isRoot,
        });
      };

      const closeContextMenu = () => {
        setContextMenu(null);
      };

      const handleDrawClick = () => {
        preservingActiveRef.current = false;
        closeContextMenu();
      };

      const handleTranslate = () => {
        closeContextMenu();
        updateAnchorPosition();
      };

      const handleBeforeShowTextEdit = () => {
        isEditingTextRef.current = true;
        setIsEditingText(true);
        setAnchorPos(null);
      };

      const handleHideTextEdit = () => {
        isEditingTextRef.current = false;
        setIsEditingText(false);
        updateAnchorPosition();
      };

      const handleNodeDragging = () => {
        if (!isDraggingRef.current) {
          isDraggingRef.current = true;
          setIsDraggingNode(true);
          setAnchorPos(null);
        }
      };

      const handleNodeDragEnd = () => {
        if (isDraggingRef.current) {
          isDraggingRef.current = false;
          setIsDraggingNode(false);
          updateAnchorPosition();
        }
      };

      const handleDataChange = () => {
        if (syncLockRef.current) return;
        if (dataChangeTimerRef.current !== null) {
          window.clearTimeout(dataChangeTimerRef.current);
        }
        dataChangeTimerRef.current = window.setTimeout(() => {
          flushMindMapDataChange();
        }, 200);
      };

      const handleScale = (scale: number) => {
        setContextMenu(null);
        if (typeof scale === "number" && Number.isFinite(scale)) {
          setZoomPercent(Math.round(scale * 100));
        }
        updateAnchorPosition();
      };

      const handleRenderRefresh = (fromTreeRenderEnd = false) => {
        if (!initialFitted && !disposed) {
          initialFitted = true;
          if (fromTreeRenderEnd && pendingFitOnRenderRef.current) {
            pendingFitOnRenderRef.current = false;
            if (actionTimerRef.current !== null) {
              window.clearTimeout(actionTimerRef.current);
              actionTimerRef.current = null;
            }
          }
          if (initFitRafId !== null) {
            window.cancelAnimationFrame(initFitRafId);
          }
          initFitRafId = window.requestAnimationFrame(() => {
            initFitRafId = null;
            if (!disposed && mindMapRef.current === instance) {
              safeFit(instance);
              scheduleMiniMapRefresh();
              updateAnchorPosition();
            }
          });
        } else if (fromTreeRenderEnd && pendingFitOnRenderRef.current && !disposed) {
          pendingFitOnRenderRef.current = false;
          if (actionTimerRef.current !== null) {
            window.clearTimeout(actionTimerRef.current);
            actionTimerRef.current = null;
          }
          if (pendingFitRafId !== null) {
            window.cancelAnimationFrame(pendingFitRafId);
          }
          pendingFitRafId = window.requestAnimationFrame(() => {
            pendingFitRafId = null;
            if (!disposed && mindMapRef.current === instance) {
              safeFit(instance);
              scheduleMiniMapRefresh();
              updateAnchorPosition();
            }
          });
        }
        scheduleMiniMapRefresh();
      };

      const handleNodeTreeRenderEnd = () => {
        if (isDraggingRef.current) {
          isDraggingRef.current = false;
          setIsDraggingNode(false);
        }
        if (preservingActiveRef.current) {
          preservingActiveRef.current = false;
          restoreActiveNodeIfNeeded(instance);
          const preserveUid = targetToUid(activeTargetRef.current);
          if (
            preserveUid &&
            !instance.renderer.findNodeByUid(preserveUid) &&
            instance.renderer.activeNodeList.length === 0
          ) {
            lastEmittedUidRef.current = null;
            activeTargetRef.current = null;
            setActiveTarget(null);
            setHasActiveNode(false);
            setCanAddSibling(false);
            onSelectRef.current(null);
            setAnchorPos(null);
          }
        }
        handleRenderRefresh(true);
        updateAnchorPosition();
      };
      const handleViewDataChange = () => {
        handleRenderRefresh(false);
        updateAnchorPosition();
      };

      const handleMiniMapViewBoxChange = (style: MindMapMiniMapResult["viewBoxStyle"]) => {
        setMiniMapViewBox(style);
      };

      instance.on("node_layout_end", handleNodeLayoutEnd);
      instance.on("node_active", handleNodeActive);
      instance.on("node_contextmenu", handleNodeContextMenu);
      instance.on("svg_mousedown", closeContextMenu);
      instance.on("draw_click", handleDrawClick);
      instance.on("node_click", closeContextMenu);
      instance.on("translate", handleTranslate);
      instance.on("drag", closeContextMenu);
      instance.on("before_show_text_edit", handleBeforeShowTextEdit);
      instance.on("hide_text_edit", handleHideTextEdit);
      instance.on("node_dragging", handleNodeDragging);
      instance.on("node_dragend", handleNodeDragEnd);
      instance.on("data_change", handleDataChange);
      instance.on("scale", handleScale);
      instance.on("node_tree_render_end", handleNodeTreeRenderEnd);
      instance.on("view_data_change", handleViewDataChange);
      instance.on("mini_map_view_box_position_change", handleMiniMapViewBoxChange);

      mindMapRef.current = instance;
      setZoomPercent(Math.round((instance.view?.scale ?? 1) * 100));
      initFitRafId = window.requestAnimationFrame(() => {
        initFitRafId = null;
        if (
          !disposed &&
          mindMapRef.current === instance &&
          container.isConnected &&
          container.clientWidth > 0 &&
          instance.renderer.root &&
          !initialFitted
        ) {
          initialFitted = true;
          safeFit(instance);
          scheduleMiniMapRefresh();
        }
      });
    };

    initInstance();

    let singleTouch: { x: number; y: number; moved: boolean } | null = null;
    let pinchState: { dist0: number; scale0: number; prevCx: number; prevCy: number } | null = null;

    const getTouchPoint = (touch: Touch) => {
      const rect = container.getBoundingClientRect();
      return { x: touch.clientX - rect.left, y: touch.clientY - rect.top };
    };

    const handleTouchStart = (event: TouchEvent) => {
      const instance = mindMapRef.current;
      if (!instance) return;
      if (event.touches.length === 1) {
        pinchState = null;
        singleTouch = {
          x: event.touches[0].clientX,
          y: event.touches[0].clientY,
          moved: false,
        };
      } else if (event.touches.length === 2) {
        event.preventDefault();
        singleTouch = null;
        const p1 = getTouchPoint(event.touches[0]);
        const p2 = getTouchPoint(event.touches[1]);
        const dist0 = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        if (dist0 > 0) {
          pinchState = {
            dist0,
            scale0: instance.view.scale || 1,
            prevCx: (p1.x + p2.x) / 2,
            prevCy: (p1.y + p2.y) / 2,
          };
          setContextMenu(null);
        }
      }
    };

    const handleTouchMove = (event: TouchEvent) => {
      const instance = mindMapRef.current;
      if (!instance) return;
      if (event.touches.length === 1 && singleTouch) {
        const dx = event.touches[0].clientX - singleTouch.x;
        const dy = event.touches[0].clientY - singleTouch.y;
        if (!singleTouch.moved && Math.hypot(dx, dy) < 5) return;
        singleTouch.moved = true;
        singleTouch.x = event.touches[0].clientX;
        singleTouch.y = event.touches[0].clientY;
        event.preventDefault();
        instance.view.translateXY(dx, dy);
        updateAnchorPosition();
        scheduleMiniMapRefresh();
      } else if (event.touches.length === 2) {
        event.preventDefault();
        const p1 = getTouchPoint(event.touches[0]);
        const p2 = getTouchPoint(event.touches[1]);
        const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        const cx = (p1.x + p2.x) / 2;
        const cy = (p1.y + p2.y) / 2;
        if (!pinchState && dist > 0) {
          pinchState = {
            dist0: dist,
            scale0: instance.view.scale || 1,
            prevCx: cx,
            prevCy: cy,
          };
          return;
        }
        if (!pinchState || pinchState.dist0 <= 0 || dist <= 0) return;
        const panDx = cx - pinchState.prevCx;
        const panDy = cy - pinchState.prevCy;
        pinchState.prevCx = cx;
        pinchState.prevCy = cy;
        if (panDx !== 0 || panDy !== 0) {
          instance.view.translateXY(panDx, panDy);
        }
        const nextScale = Math.max(0.25, Math.min(2.5, pinchState.scale0 * (dist / pinchState.dist0)));
        instance.view.setScale(nextScale, cx, cy);
        setZoomPercent(Math.round(nextScale * 100));
        updateAnchorPosition();
        scheduleMiniMapRefresh();
      }
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) pinchState = null;
      if (event.touches.length === 0) singleTouch = null;
    };

    const handleContainerWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
      }
    };

    const preventSafariGesture = (event: Event) => {
      event.preventDefault();
    };

    container.addEventListener("touchstart", handleTouchStart, { passive: false });
    container.addEventListener("touchmove", handleTouchMove, { passive: false });
    container.addEventListener("touchend", handleTouchEnd, { passive: true });
    container.addEventListener("touchcancel", handleTouchEnd, { passive: true });
    container.addEventListener("wheel", handleContainerWheel, { passive: false });
    document.addEventListener("gesturestart", preventSafariGesture, { passive: false });
    document.addEventListener("gesturechange", preventSafariGesture, { passive: false });
    document.addEventListener("gestureend", preventSafariGesture, { passive: false });

    const observer = new ResizeObserver(() => {
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
      }
      resizeTimer = window.setTimeout(() => {
        if (disposed) return;
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        if (!mindMapRef.current) {
          initInstance();
          return;
        }
        try {
          mindMapRef.current.resize();
          scheduleMiniMapRefresh();
          updateAnchorPosition();
        } catch {
          // 忽略卸载边缘期 resize 异常
        }
      }, 80);
    });
    observer.observe(container);

    return () => {
      disposed = true;
      if (dataChangeTimerRef.current !== null) {
        flushMindMapDataChange();
      }
      observer.disconnect();
      container.removeEventListener("touchstart", handleTouchStart);
      container.removeEventListener("touchmove", handleTouchMove);
      container.removeEventListener("touchend", handleTouchEnd);
      container.removeEventListener("touchcancel", handleTouchEnd);
      container.removeEventListener("wheel", handleContainerWheel);
      document.removeEventListener("gesturestart", preventSafariGesture);
      document.removeEventListener("gesturechange", preventSafariGesture);
      document.removeEventListener("gestureend", preventSafariGesture);
      window.removeEventListener("keydown", handleWindowKeyDown, true);
      window.removeEventListener("mousedown", handleWindowMouseDown);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      if (initFitRafId !== null) window.cancelAnimationFrame(initFitRafId);
      if (pendingFitRafId !== null) window.cancelAnimationFrame(pendingFitRafId);
      if (actionTimerRef.current !== null) {
        window.clearTimeout(actionTimerRef.current);
        actionTimerRef.current = null;
      }
      if (dataChangeTimerRef.current !== null) {
        window.clearTimeout(dataChangeTimerRef.current);
        dataChangeTimerRef.current = null;
      }
      if (syncUnlockTimerRef.current !== null) {
        window.clearTimeout(syncUnlockTimerRef.current);
        syncUnlockTimerRef.current = null;
      }
      if (miniMapRafRef.current !== null) {
        window.cancelAnimationFrame(miniMapRafRef.current);
        miniMapRafRef.current = null;
      }
      if (anchorRafRef.current !== null) {
        window.cancelAnimationFrame(anchorRafRef.current);
        anchorRafRef.current = null;
      }
      const instance = mindMapRef.current;
      mindMapRef.current = null;
      if (instance) {
        const rendererInternal = instance.renderer as unknown as {
          renderTimer?: number;
          emitNodeActiveEventTimer?: number;
          renderTree?: unknown;
        };
        if (rendererInternal.renderTimer !== undefined) {
          window.clearTimeout(rendererInternal.renderTimer);
        }
        if (rendererInternal.emitNodeActiveEventTimer !== undefined) {
          window.clearTimeout(rendererInternal.emitNodeActiveEventTimer);
        }
        rendererInternal.renderTree = null;
        instance.destroy();
      }
    };
  }, [
    applyTargetPhase,
    flushMindMapDataChange,
    restoreActiveNodeIfNeeded,
    safeFit,
    scheduleMiniMapRefresh,
    updateAnchorPosition,
  ]);

  useEffect(() => {
    const instance = mindMapRef.current;
    if (!instance) return;
    const incomingFp = computeDocFingerprint(doc, internalPlugin, phaseFilter);
    if (incomingFp === lastSyncedFingerprintRef.current) return;

    if (dataChangeTimerRef.current !== null) {
      window.clearTimeout(dataChangeTimerRef.current);
      dataChangeTimerRef.current = null;
    }

    const currentTree = instance.getData();
    const expandMap = collectExpandMap(currentTree);
    const nextTree = docToMindMapTree(doc, {
      expandMode: expandModeRef.current,
      phaseFilter,
      getItemTags: internalPlugin?.getNodeTags,
    });
    applyExpandMap(nextTree, expandMap);

    const preserveUid = targetToUid(activeTargetRef.current);
    if (preserveUid && resolveTargetFromUid(preserveUid, doc)) {
      markActiveInTree(nextTree, preserveUid);
      preservingActiveRef.current = true;
    } else {
      preservingActiveRef.current = false;
    }

    lastSyncedFingerprintRef.current = incomingFp;
    syncLockRef.current = true;
    if (syncUnlockTimerRef.current !== null) {
      window.clearTimeout(syncUnlockTimerRef.current);
    }
    syncUnlockTimerRef.current = window.setTimeout(() => {
      syncLockRef.current = false;
      preservingActiveRef.current = false;
      syncUnlockTimerRef.current = null;
    }, 220);

    const textEdit = getTextEdit(instance);
    if (textEdit?.isShowTextEdit?.()) {
      textEdit.hideEditTextBox?.();
    }
    instance.updateData(nextTree);
    restoreActiveNodeIfNeeded(instance);
    updateAnchorPosition();
  }, [doc, internalPlugin, phaseFilter, restoreActiveNodeIfNeeded, updateAnchorPosition]);

  useEffect(() => {
    updateAnchorPosition();
  }, [
    doc,
    activeTarget,
    contextMenu,
    drawerOpen,
    isEditingText,
    isDraggingNode,
    updateAnchorPosition,
  ]);

  useEffect(() => {
    activeTargetRef.current = selected;
    setActiveTarget(selected);
    const instance = mindMapRef.current;
    if (!instance) return;
    const targetUid = targetToUid(selected);
    if (targetUid === lastEmittedUidRef.current) return;
    lastEmittedUidRef.current = targetUid;

    if (!targetUid) {
      setHasActiveNode(false);
      setCanAddSibling(false);
      if (instance.renderer.activeNodeList.length > 0) {
        instance.execCommand("CLEAR_ACTIVE_NODE");
      }
      return;
    }

    setHasActiveNode(true);
    setCanAddSibling(selected?.kind !== "project");
    const node = instance.renderer.findNodeByUid(targetUid);
    if (node) {
      if (!node.getData("isActive")) {
        const activatable = node as MindMapNode & { active?: () => void };
        activatable.active?.();
      }
    } else {
      instance.execCommand("GO_TARGET_NODE", targetUid);
    }
  }, [selected]);

  const handleLayoutChange = useCallback(
    (nextLayout: LayoutMode) => {
      setLayout(nextLayout);
      const instance = mindMapRef.current;
      if (!instance) return;
      pendingFitOnRenderRef.current = true;
      instance.setLayout(nextLayout);
      schedulePostActionFit(180);
    },
    [schedulePostActionFit],
  );

  const handleAddChild = useCallback(() => {
    const instance = mindMapRef.current;
    if (!instance || instance.renderer.activeNodeList.length === 0) return;
    instance.execCommand("INSERT_CHILD_NODE");
  }, []);

  const handleAddSibling = useCallback(() => {
    const instance = mindMapRef.current;
    const active = instance?.renderer.activeNodeList[0];
    if (!instance || !active || active.isRoot) return;
    instance.execCommand("INSERT_NODE");
  }, []);

  const handleInspectSelected = useCallback(() => {
    const instance = mindMapRef.current;
    const activeNode = instance?.renderer.activeNodeList[0] ?? null;
    const activeUid = activeNode
      ? String(activeNode.getData("uid") ?? activeNode.uid ?? "")
      : targetToUid(activeTarget);
    if (!activeUid) return;

    let target = resolveTargetFromUid(activeUid, docRef.current);
    if (!target) {
      const syncedDoc = flushMindMapDataChange();
      if (syncedDoc) {
        target = resolveTargetFromUid(activeUid, syncedDoc);
      }
    }
    if (target) {
      onOpenInspectorRef.current(target);
    } else {
      onNotifyRef.current?.("请先选中一个有效节点", "info");
    }
  }, [activeTarget, flushMindMapDataChange]);

  const handleExpandCore = useCallback(() => {
    const instance = mindMapRef.current;
    if (!instance?.renderer.renderTree) return;
    expandModeRef.current = "core";
    const renderTree = instance.renderer.renderTree;
    renderTree.data.expand = true;
    const expandDescendants = (children?: MindMapNodeData[]) => {
      for (const child of children ?? []) {
        child.data.expand = true;
        if (child.children?.length) expandDescendants(child.children);
      }
    };
    for (const tierNode of renderTree.children ?? []) {
      const uid = tierNode.data?.uid;
      const isSecondaryTier = uid === "p1" || uid === "p2";
      if (uid === "p0" || isSecondaryTier) {
        tierNode.data.dir = uid === "p0" ? "right" : "left";
      }
      tierNode.data.expand = true;
      for (const modNode of tierNode.children ?? []) {
        modNode.data.expand = !isSecondaryTier;
        expandDescendants(modNode.children);
      }
    }
    instance.render(() => {
      schedulePostActionFit(50);
    });
  }, [schedulePostActionFit]);

  const handleExpandAll = useCallback(() => {
    const instance = mindMapRef.current;
    if (!instance) return;
    expandModeRef.current = "all";
    instance.execCommand("EXPAND_ALL");
    schedulePostActionFit(60);
  }, [schedulePostActionFit]);

  const handleCollapseModules = useCallback(() => {
    const instance = mindMapRef.current;
    if (!instance) return;
    expandModeRef.current = "modules";
    instance.execCommand("UNEXPAND_TO_LEVEL", 2);
    schedulePostActionFit(60);
  }, [schedulePostActionFit]);

  const handleFit = useCallback(() => {
    safeFit();
    scheduleMiniMapRefresh();
  }, [safeFit, scheduleMiniMapRefresh]);

  const handleZoomOut = useCallback(() => {
    mindMapRef.current?.view.narrow();
    scheduleMiniMapRefresh();
  }, [scheduleMiniMapRefresh]);

  const handleZoomIn = useCallback(() => {
    mindMapRef.current?.view.enlarge();
    scheduleMiniMapRefresh();
  }, [scheduleMiniMapRefresh]);

  useEffect(() => {
    registerFlush?.(() => {
      flushMindMapDataChange();
    });
    return () => registerFlush?.(null);
  }, [flushMindMapDataChange, registerFlush]);

  const handleExport = useCallback(async (format: "png" | "xmind") => {
    const instance = mindMapRef.current;
    if (!instance) return;
    setExporting(true);
    try {
      const filename = sanitizeExportName(docRef.current.project.title);
      await instance.export(format, true, filename);
      onNotifyRef.current?.(
        format === "png" ? `已导出 ${filename}.png` : `已导出 ${filename}.xmind`,
        "success",
      );
    } catch (error) {
      onNotifyRef.current?.(
        error instanceof Error ? error.message : "导出思维导图失败",
        "error",
      );
    } finally {
      setExporting(false);
    }
  }, []);

  const handleMiniMapMouseDown = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    mindMapRef.current?.miniMap?.onMousedown(event.nativeEvent);
  }, []);

  const handleMiniMapViewBoxMouseDown = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    mindMapRef.current?.miniMap?.onViewBoxMousedown(event.nativeEvent);
  }, []);

  const handleClosePopover = useCallback(() => {
    setAnchorPos(null);
    const instance = mindMapRef.current;
    if (instance && instance.renderer.activeNodeList.length > 0) {
      instance.execCommand("CLEAR_ACTIVE_NODE");
    } else {
      lastEmittedUidRef.current = null;
      activeTargetRef.current = null;
      setActiveTarget(null);
      setHasActiveNode(false);
      setCanAddSibling(false);
      onSelectRef.current(null);
    }
  }, []);

  const phaseFilterOptions = useMemo(() => {
    const options: Array<{ value: MindMapPhaseFilter; label: ReactNode }> = [
      {
        value: "phase1",
        label: (
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#C85A32]"
            />
            <span>1期</span>
            <span className="font-mono-num text-[11px] opacity-75">{phaseSummary.phase1}</span>
          </span>
        ),
      },
      {
        value: "phase1_2",
        label: (
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span>1+2期</span>
            <span className="font-mono-num text-[11px] opacity-75">
              {phaseSummary.phase1 + phaseSummary.phase2}
            </span>
          </span>
        ),
      },
      {
        value: "phase1_2_3",
        label: (
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span>1+2+3期</span>
            <span className="font-mono-num text-[11px] opacity-75">{phaseSummary.active}</span>
          </span>
        ),
      },
    ];
    if (phaseSummary.none > 0) {
      options.push({
        value: "none",
        label: (
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span>暂不做</span>
            <span className="font-mono-num text-[11px] opacity-75">{phaseSummary.none}</span>
          </span>
        ),
      });
    }
    return options;
  }, [phaseSummary]);

  const targetMeta = resolveTargetMeta(activeTarget, doc);
  const contextMenuCanSetPhase = Boolean(
    contextMenu?.target && contextMenu.target.kind !== "project",
  );
  const showAnchorPopover = Boolean(
    anchorPos &&
      targetMeta &&
      activeTarget &&
      activeTarget.kind !== "project" &&
      !contextMenu &&
      !drawerOpen &&
      !isEditingText &&
      !isDraggingNode,
  );

  const mobileMoreMenuItems: MenuProps["items"] = [
    {
      key: "expand-core",
      label: "展开核心需求",
      onClick: handleExpandCore,
    },
    {
      key: "expand-all",
      icon: <ExpandOutlined />,
      label: "全部展开",
      onClick: handleExpandAll,
    },
    {
      key: "collapse-modules",
      icon: <CompressOutlined />,
      label: "仅看模块层",
      onClick: handleCollapseModules,
    },
    { type: "divider" },
    {
      key: "add-child",
      icon: <BranchesOutlined />,
      label: "插入子节点",
      disabled: !hasActiveNode,
      onClick: handleAddChild,
    },
    {
      key: "add-sibling",
      icon: <PlusOutlined />,
      label: "插入同级节点",
      disabled: !canAddSibling,
      onClick: handleAddSibling,
    },
    { type: "divider" },
    {
      type: "group",
      label: "导图布局",
      children: LAYOUT_OPTIONS.map((opt) => ({
        key: `layout-${opt.value}`,
        label: opt.value === layout ? `✓ ${opt.label}` : opt.label,
        onClick: () => handleLayoutChange(opt.value),
      })),
    },
    { type: "divider" },
    {
      key: "export-png",
      icon: <FileImageOutlined />,
      label: "导出高清 PNG",
      onClick: () => void handleExport("png"),
    },
    {
      key: "export-xmind",
      icon: <FileTextOutlined />,
      label: "导出 .xmind 原文件",
      onClick: () => void handleExport("xmind"),
    },
  ];

  return (
    <ConfigProvider
      theme={{
        token: {
          colorPrimary: "#C85A32",
          colorBgContainer: "#FFFDF9",
          colorBorder: "#E4DDD1",
          colorText: "#1F1D1A",
          borderRadius: 7,
          fontSize: 12,
        },
      }}
    >
      <div className="relative h-full w-full min-h-0 overflow-hidden select-none bg-[#F6F3EC]">
        <div ref={containerRef} className="h-full w-full" />

        <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex justify-center md:inset-x-3 md:top-3">
          <div className="pointer-events-auto block w-full max-w-full md:hidden">
            <div className="flex items-center gap-1.5 rounded-xl border border-[#E4DDD1] bg-[#FFFDF9]/94 px-2 py-1.5 shadow-sm backdrop-blur-md">
              <div className="mobile-scroll-x min-w-0 flex-1 overflow-x-auto">
                <Segmented<MindMapPhaseFilter>
                  size="small"
                  value={phaseFilter}
                  onChange={(nextFilter) => {
                    setContextMenu(null);
                    setPhaseFilter(nextFilter);
                  }}
                  options={phaseFilterOptions}
                />
              </div>
              <Button
                size="small"
                type="primary"
                icon={<EditOutlined />}
                disabled={!activeTarget}
                onClick={handleInspectSelected}
                style={{ flexShrink: 0 }}
              >
                详情
              </Button>
              <Dropdown trigger={["click"]} menu={{ items: mobileMoreMenuItems }} placement="bottomRight">
                <Button size="small" icon={<MoreOutlined />} aria-label="更多画布操作" style={{ flexShrink: 0 }} />
              </Dropdown>
            </div>
          </div>

          <Card
            size="small"
            variant="outlined"
            className="pointer-events-auto hidden! max-w-full md:block!"
            style={{
              background: "rgba(255, 253, 249, 0.94)",
              backdropFilter: "blur(12px)",
              borderColor: "#E4DDD1",
              boxShadow: "0 10px 26px -12px rgba(24, 22, 20, 0.16)",
            }}
            styles={{
              body: {
                padding: "4px 6px",
              },
            }}
          >
            <Space size={[4, 4]} wrap align="center" className="justify-center xl:flex-nowrap!">
              <Select<LayoutMode>
                size="small"
                value={layout}
                onChange={handleLayoutChange}
                options={LAYOUT_OPTIONS}
                style={{ width: 114 }}
                popupMatchSelectWidth={false}
              />

              <Tooltip
                title={`单期分布：一期 ${phaseSummary.phase1} · 二期 ${phaseSummary.phase2} · 三期 ${phaseSummary.phase3} · 暂不做 ${phaseSummary.none}`}
              >
                <span className="shrink-0">
                  <Segmented<MindMapPhaseFilter>
                    size="small"
                    value={phaseFilter}
                    onChange={(nextFilter) => {
                      setContextMenu(null);
                      setPhaseFilter(nextFilter);
                    }}
                    options={phaseFilterOptions}
                  />
                </span>
              </Tooltip>

              <span className="hidden h-4 w-px shrink-0 bg-[#E4DDD1] md:inline-block" />

              <Tooltip title="选中节点后为其插入子节点 (Tab)">
                <span>
                  <Button
                    size="small"
                    icon={<BranchesOutlined />}
                    disabled={!hasActiveNode}
                    onClick={handleAddChild}
                  >
                    子节点
                  </Button>
                </span>
              </Tooltip>

              <Tooltip title="选中非根节点后插入同级节点 (Enter)">
                <span>
                  <Button
                    size="small"
                    icon={<PlusOutlined />}
                    disabled={!canAddSibling}
                    onClick={handleAddSibling}
                  >
                    同级
                  </Button>
                </span>
              </Tooltip>

              <Tooltip title={activeTarget ? "在右侧抽屉编辑节点详情" : "请先选中一个节点"}>
                <span>
                  <Button
                    size="small"
                    type="primary"
                    icon={<EditOutlined />}
                    disabled={!activeTarget}
                    onClick={handleInspectSelected}
                  >
                    详情
                  </Button>
                </span>
              </Tooltip>

              <span className="hidden h-4 w-px shrink-0 bg-[#E4DDD1] md:inline-block" />

              <Button size="small" onClick={handleExpandCore}>
                展开核心
              </Button>
              <Button size="small" icon={<ExpandOutlined />} onClick={handleExpandAll}>
                全展
              </Button>
              <Button size="small" icon={<CompressOutlined />} onClick={handleCollapseModules}>
                收起
              </Button>
              <Button size="small" icon={<FullscreenOutlined />} onClick={handleFit}>
                适应
              </Button>

              <Space.Compact size="small">
                <Tooltip title="缩小">
                  <Button icon={<ZoomOutOutlined />} onClick={handleZoomOut} aria-label="缩小" />
                </Tooltip>
                <Tooltip title="点击适应画布">
                  <Button
                    onClick={handleFit}
                    style={{ minWidth: 46, fontVariantNumeric: "tabular-nums" }}
                  >
                    {zoomPercent}%
                  </Button>
                </Tooltip>
                <Tooltip title="放大">
                  <Button icon={<ZoomInOutlined />} onClick={handleZoomIn} aria-label="放大" />
                </Tooltip>
              </Space.Compact>

              <span className="hidden h-4 w-px shrink-0 bg-[#E4DDD1] md:inline-block" />

              <Dropdown
                trigger={["click"]}
                menu={{
                  items: [
                    { key: "png", icon: <FileImageOutlined />, label: "导出高清 PNG" },
                    { key: "xmind", icon: <FileTextOutlined />, label: "导出 .xmind 原文件" },
                  ],
                  onClick: ({ key }) => {
                    if (key === "png" || key === "xmind") {
                      void handleExport(key);
                    }
                  },
                }}
              >
                <Button size="small" icon={<DownloadOutlined />} loading={exporting}>
                  导出
                </Button>
              </Dropdown>
            </Space>
          </Card>
        </div>

        {showAnchorPopover && anchorPos && targetMeta && activeTarget && (
          <div
            ref={popoverRef}
            onMouseDown={(event) => event.stopPropagation()}
            className="absolute z-30 rounded-xl border border-[#3D3731] bg-[#211E1B] text-[#F6F3EC]"
            style={
              anchorPos.compact
                ? {
                    left: 12,
                    right: 12,
                    bottom: "calc(12px + env(safe-area-inset-bottom))",
                    boxShadow: "0 14px 34px -8px rgba(20, 18, 16, 0.42)",
                  }
                : {
                    left: anchorPos.left,
                    top: anchorPos.top,
                    width: POPOVER_WIDTH,
                    maxWidth: "calc(100% - 24px)",
                    boxShadow: "0 14px 34px -8px rgba(20, 18, 16, 0.42)",
                  }
            }
          >
            {!anchorPos.compact && (
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute h-[10px] w-[10px] rotate-45 bg-[#211E1B] ${
                  anchorPos.placement === "top"
                    ? "-bottom-[5px] border-r border-b border-[#3D3731]"
                    : "-top-[5px] border-l border-t border-[#3D3731]"
                }`}
                style={{ left: anchorPos.arrowLeft - 5 }}
              />
            )}
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-[#D6CFC5]">
                  {targetMeta.badgeText}
                </span>
                <span
                  className="min-w-0 flex-1 truncate text-[12px] font-medium text-[#F6F3EC]"
                  title={targetMeta.label}
                >
                  {targetMeta.shortTitle}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={handleInspectSelected}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-[#F6F3EC] transition-colors hover:bg-white/15"
                >
                  <EditOutlined style={{ fontSize: 11 }} />
                  <span>详情</span>
                </button>
                <button
                  type="button"
                  aria-label="关闭选期浮卡"
                  onClick={handleClosePopover}
                  className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-md text-[#A7A096] transition-colors hover:bg-white/10 hover:text-[#F6F3EC]"
                >
                  <CloseOutlined style={{ fontSize: 10 }} />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5 px-3 py-2">
              {PHASE_ORDER.map((phase) => {
                const styleMeta = POPOVER_PHASE_STYLE[phase];
                const isCurrent = targetMeta.activePhase === phase;
                return (
                  <button
                    key={phase}
                    type="button"
                    onClick={() => applyTargetPhase(activeTarget, phase)}
                    className={`inline-flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1 py-1.5 text-[11px] leading-none transition-colors ${
                      isCurrent
                        ? "font-semibold text-white"
                        : "bg-[#2E2A26] font-medium text-[#EAE4DC] hover:bg-[#3A3530]"
                    }`}
                    style={
                      isCurrent
                        ? { backgroundColor: styleMeta.activeBg }
                        : undefined
                    }
                  >
                    {!isCurrent && (
                      <span
                        aria-hidden="true"
                        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: styleMeta.dotColor }}
                      />
                    )}
                    <span>{styleMeta.label}</span>
                    <span
                      className="font-mono text-[10px]"
                      style={{ opacity: isCurrent ? 0.88 : 0.58 }}
                    >
                      {styleMeta.keyHint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 hidden w-max max-w-[calc(100%-24px)] -translate-x-1/2 md:block">
          <div className="rounded-full border border-[#E4DDD1] bg-[#FFFDF9]/90 px-3.5 py-1 text-center text-[11px] text-[#696259] shadow-xs backdrop-blur-sm">
            单击节点就近选期 · 1/2/3/0 设一/二/三期/暂不做 · 双击改字 · 右键更多 · Tab 子节点 · Enter 同级
          </div>
        </div>

        {contextMenu && (
          <div
            ref={contextMenuRef}
            role="menu"
            onMouseDown={(event) => event.stopPropagation()}
            onContextMenu={(event) => event.preventDefault()}
            className="absolute z-30 rounded-lg border border-[#E4DDD1] bg-[#FFFDF9] p-1.5"
            style={{
              left: contextMenu.x,
              top: contextMenu.y,
              width: 220,
              boxShadow: "0 12px 30px -10px rgba(24, 22, 20, 0.22)",
            }}
          >
            <div
              className="truncate border-b border-[#EFE8DC] px-2.5 py-1.5 text-[11px] font-medium text-[#696259]"
              title={contextMenu.title}
            >
              {contextMenu.title}
            </div>
            {contextMenuCanSetPhase && (
              <>
                <div className="py-1">
                  {PHASE_ORDER.map((phase) => {
                    const meta = PHASE_META[phase];
                    const isCurrent = contextMenu.activePhase === phase;
                    return (
                      <button
                        key={phase}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          const target = contextMenu.target;
                          setContextMenu(null);
                          applyTargetPhase(target, phase);
                        }}
                        className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[12px] text-[#1F1D1A] transition-colors hover:bg-[#FAF7F2]"
                        style={
                          isCurrent
                            ? { backgroundColor: meta.bgColor, fontWeight: 600 }
                            : undefined
                        }
                      >
                        <span className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="inline-block h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: meta.color }}
                          />
                          <span>设为{meta.label}</span>
                        </span>
                        <span className="font-mono text-[11px] text-[#8D857B]">{meta.keyHint}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="my-0.5 h-px bg-[#EFE8DC]" />
              </>
            )}
            <div className="pt-1">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  handleAddChild();
                }}
                className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[12px] text-[#1F1D1A] transition-colors hover:bg-[#FAF7F2]"
              >
                <span className="flex items-center gap-2">
                  <BranchesOutlined className="text-[#696259]" />
                  <span>插入子节点</span>
                </span>
                <span className="font-mono text-[11px] text-[#8D857B]">Tab</span>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!contextMenu.canAddSibling}
                onClick={() => {
                  if (!contextMenu.canAddSibling) return;
                  setContextMenu(null);
                  handleAddSibling();
                }}
                className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[12px] text-[#1F1D1A] transition-colors hover:bg-[#FAF7F2] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
              >
                <span className="flex items-center gap-2">
                  <PlusOutlined className="text-[#696259]" />
                  <span>插入同级</span>
                </span>
                <span className="font-mono text-[11px] text-[#8D857B]">Enter</span>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!contextMenu.target}
                onClick={() => {
                  const target = contextMenu.target;
                  setContextMenu(null);
                  if (target) onOpenInspectorRef.current(target);
                  else handleInspectSelected();
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] text-[#1F1D1A] transition-colors hover:bg-[#FAF7F2] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
              >
                <EditOutlined className="text-[#C85A32]" />
                <span>打开详情抽屉</span>
              </button>
            </div>
          </div>
        )}

        <div
          className="absolute right-3 z-20 flex md:hidden flex-col items-end gap-1.5"
          style={{
            bottom: showAnchorPopover && anchorPos?.compact
              ? "calc(112px + env(safe-area-inset-bottom))"
              : "calc(12px + env(safe-area-inset-bottom))",
          }}
        >
          <div className="flex flex-col overflow-hidden rounded-xl border border-[#E4DDD1] bg-[#FFFDF9]/95 shadow-md backdrop-blur-md">
            <Button
              type="text"
              icon={<ZoomInOutlined />}
              aria-label="放大画布"
              onClick={handleZoomIn}
              style={{ width: 40, height: 38, borderRadius: 0 }}
            />
            <div className="h-px bg-[#EFE8DC]" />
            <Button
              type="text"
              aria-label="适应画布"
              onClick={handleFit}
              className="font-mono-num"
              style={{ width: 40, height: 34, borderRadius: 0, fontSize: 11, padding: 0 }}
            >
              {zoomPercent}%
            </Button>
            <div className="h-px bg-[#EFE8DC]" />
            <Button
              type="text"
              icon={<ZoomOutOutlined />}
              aria-label="缩小画布"
              onClick={handleZoomOut}
              style={{ width: 40, height: 38, borderRadius: 0 }}
            />
            <div className="h-px bg-[#EFE8DC]" />
            <Button
              type="text"
              icon={<FullscreenOutlined />}
              aria-label="适应全图"
              onClick={handleFit}
              style={{ width: 40, height: 36, borderRadius: 0 }}
            />
          </div>
        </div>

        <div className="absolute right-3 bottom-3 z-20 hidden md:flex flex-col items-end gap-2">
          {miniMapOpen && miniMapData && (
            <div
              onMouseDown={handleMiniMapMouseDown}
              className="relative overflow-hidden rounded-lg border border-[#D6CCBD] bg-[#FFFDF9]/95 shadow-md"
              style={{ width: MINI_MAP_WIDTH, height: MINI_MAP_HEIGHT, cursor: "grab" }}
            >
              <div
                className="pointer-events-none absolute"
                style={{
                  left: miniMapData.miniMapBoxLeft,
                  top: miniMapData.miniMapBoxTop,
                  transform: `scale(${miniMapData.miniMapBoxScale})`,
                  transformOrigin: "left top",
                }}
                dangerouslySetInnerHTML={{ __html: miniMapData.svgHTML }}
              />
              {miniMapViewBox && (
                <div
                  onMouseDown={handleMiniMapViewBoxMouseDown}
                  className="absolute border border-[#C85A32] bg-[#C85A32]/12"
                  style={{
                    left: miniMapViewBox.left,
                    top: miniMapViewBox.top,
                    right: miniMapViewBox.right,
                    bottom: miniMapViewBox.bottom,
                    cursor: "move",
                  }}
                />
              )}
            </div>
          )}

          <Button
            size="small"
            type={miniMapOpen ? "primary" : "default"}
            icon={<AimOutlined />}
            onClick={() => setMiniMapOpen((open) => !open)}
          >
            {miniMapOpen ? "收起缩略图" : "缩略图"}
          </Button>
        </div>
      </div>
    </ConfigProvider>
  );
}

export default SimpleMindMapView;
