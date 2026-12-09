import type { MindMapNodeData, MindMapTag } from "simple-mind-map";
import {
  PHASE_META,
  defaultPhaseForTier,
  formatModulePhaseSummary,
  isPhaseId,
  matchesPhaseFilter,
} from "./phases";
import type {
  InternalPlugin,
  MindMapPhaseFilter,
  MindMapTagMeta,
  RequirementItem,
  RequirementModule,
  ScopeDocument,
  TierId,
} from "../types/scope";

export const ATELIER_THEME_NAME = "atelierWarm";

export const ATELIER_MINDMAP_THEME: Record<string, unknown> = {
  backgroundColor: "#F6F3EC",
  lineStyle: "curve",
  rootLineKeepSameInCurve: true,
  lineWidth: 2,
  lineColor: "#BEB4A6",
  lineRadius: 6,
  paddingX: 15,
  paddingY: 8,
  root: {
    shape: "rectangle",
    fillColor: "#1F1D1A",
    color: "#FFFDF9",
    borderColor: "transparent",
    borderWidth: 0,
    borderRadius: 10,
    fontSize: 16,
    fontWeight: "bold",
    fontFamily: '"PingFang SC", "Microsoft YaHei", sans-serif',
    hoverRectColor: "#C85A32",
    hoverRectRadius: 10,
  },
  second: {
    shape: "rectangle",
    marginX: 88,
    marginY: 40,
    fillColor: "#FFFFFF",
    color: "#1F1D1A",
    borderColor: "#D6CCBD",
    borderWidth: 1.5,
    borderRadius: 8,
    fontSize: 14.5,
    fontWeight: "bold",
    fontFamily: '"PingFang SC", "Microsoft YaHei", sans-serif',
    hoverRectColor: "#C85A32",
    hoverRectRadius: 8,
  },
  node: {
    shape: "rectangle",
    marginX: 60,
    marginY: 16,
    fillColor: "#FFFFFF",
    color: "#1F1D1A",
    borderColor: "#E6E0D6",
    borderWidth: 1,
    borderRadius: 6,
    fontSize: 13,
    fontWeight: "normal",
    fontFamily: '"PingFang SC", "Microsoft YaHei", sans-serif',
    hoverRectColor: "#C85A32",
    hoverRectRadius: 6,
    tagPlacement: "right",
  },
};

const TIER_STYLES: Record<
  TierId,
  { fillColor: string; borderColor: string; color: string }
> = {
  p0: { fillColor: "#FFF5F1", borderColor: "#C85A32", color: "#9E3E1D" },
  p1: { fillColor: "#F2F8F5", borderColor: "#2F6F5E", color: "#235749" },
  p2: { fillColor: "#F8F4EE", borderColor: "#7B6852", color: "#5C4D3C" },
};

const TAG_STYLE_BASE = {
  radius: 4,
  fontSize: 11,
  height: 20,
  paddingX: 6,
} as const;

export interface DocToMindMapOptions {
  expandMode?: "core" | "all" | "modules";
  phaseFilter?: MindMapPhaseFilter;
  getItemTags?: (item: RequirementItem) => MindMapTagMeta[];
}

const FOCUS_BADGE_COLORS: Record<
  Exclude<MindMapPhaseFilter, "phase1_2_3">,
  { fill: string; color: string }
> = {
  phase1: { fill: PHASE_META.phase1.bgColor, color: PHASE_META.phase1.color },
  phase1_2: { fill: "#E8F2ED", color: "#235749" },
  none: { fill: PHASE_META.none.bgColor, color: PHASE_META.none.color },
};

export function buildItemTags(
  item: RequirementItem,
  phaseFilter: MindMapPhaseFilter = "phase1_2_3",
  getItemTags?: (item: RequirementItem) => MindMapTagMeta[],
): MindMapTag[] {
  const isNarrowFocus = phaseFilter !== "phase1_2_3";
  const isDimmed = isNarrowFocus && !matchesPhaseFilter(item.phase, phaseFilter);
  const meta = PHASE_META[item.phase] ?? PHASE_META.none;
  const phaseTag: MindMapTag = {
    text: meta.shortLabel,
    style: {
      ...TAG_STYLE_BASE,
      fill: isDimmed ? "#EDE8DF" : meta.bgColor,
      color: isDimmed ? "#A7A096" : meta.color,
    },
  };
  const customTags = (getItemTags?.(item) ?? []).map((tag) => ({
    text: tag.text,
    style: {
      ...TAG_STYLE_BASE,
      fill: isDimmed ? "#EDE8DF" : tag.bgColor || "#EFE8DC",
      color: isDimmed ? "#A7A096" : tag.color,
    },
  }));
  return [phaseTag, ...customTags];
}

export function buildModuleSummaryTag(
  text: string,
  phaseFilter: MindMapPhaseFilter = "phase1_2_3",
  isMuted = false,
): MindMapTag {
  const isNarrowFocus = phaseFilter !== "phase1_2_3";
  const badgeColor = isNarrowFocus ? FOCUS_BADGE_COLORS[phaseFilter] : null;
  const fill = !badgeColor ? "#EFE8DC" : isMuted ? "#EDE8DF" : badgeColor.fill;
  const color = !badgeColor ? "#5C544B" : isMuted ? "#A7A096" : badgeColor.color;
  return {
    text,
    style: {
      ...TAG_STYLE_BASE,
      fill,
      color,
    },
  };
}

export function buildModuleCountTag(includedCount: number, totalCount: number): MindMapTag {
  return buildModuleSummaryTag(`${includedCount}/${totalCount}`);
}

export function docToMindMapTree(
  doc: ScopeDocument,
  opts: DocToMindMapOptions = {},
): MindMapNodeData {
  const expandMode = opts.expandMode ?? "core";
  const phaseFilter = opts.phaseFilter ?? "phase1_2_3";
  const isNarrowFocus = phaseFilter !== "phase1_2_3";

  const tierNodes: MindMapNodeData[] = doc.tiers.map((tier) => {
    const tierStyle = TIER_STYLES[tier.id] ?? TIER_STYLES.p2;
    const tierModules = doc.modules.filter((mod) => mod.tierId === tier.id);

    const moduleNodes: MindMapNodeData[] = tierModules.map((mod) => {
      const hasPhaseMatch =
        !isNarrowFocus || mod.items.some((item) => matchesPhaseFilter(item.phase, phaseFilter));
      const summaryText =
        formatModulePhaseSummary(mod.items, phaseFilter) ||
        (mod.items.length > 0 ? "暂不做" : "0 项");
      const modExpand =
        expandMode === "all"
          ? true
          : expandMode === "modules"
            ? false
            : mod.tierId === "p0";

      const itemNodes: MindMapNodeData[] = mod.items.map((item) => {
        const tag = buildItemTags(item, phaseFilter, opts.getItemTags);
        const isHit = !isNarrowFocus || matchesPhaseFilter(item.phase, phaseFilter);
        const isMuted = isNarrowFocus && !isHit;
        const isNoneInDefault = !isNarrowFocus && item.phase === "none";
        const fillColor = isMuted ? "#FBF9F5" : isNoneInDefault ? "#FAF7F2" : "#FFFFFF";
        const color = isMuted ? "#BDB6AC" : isNoneInDefault ? "#8D857B" : "#1F1D1A";
        const itemMeta = PHASE_META[item.phase] ?? PHASE_META.none;
        const borderColor = isMuted
          ? "#EDE8DF"
          : isNarrowFocus
            ? itemMeta.borderColor
            : "#E6E0D6";
        const borderWidth = isNarrowFocus && isHit ? 1.5 : 1;
        const borderDasharray = isMuted || isNoneInDefault ? "4,3" : "none";

        return {
          data: {
            uid: item.id,
            text: item.title,
            expand: true,
            color,
            fillColor,
            borderColor,
            borderWidth,
            borderDasharray,
            tag,
          },
          children: [],
        };
      });

      return {
        data: {
          uid: mod.id,
          text: mod.code ? `${mod.code} ${mod.title}` : mod.title,
          expand: modExpand,
          fillColor: hasPhaseMatch ? "#FFFFFF" : "#FBF9F5",
          borderColor: hasPhaseMatch ? "#D5CCC0" : "#EDE8DF",
          borderWidth: 1.5,
          color: hasPhaseMatch ? "#1F1D1A" : "#A7A096",
          fontWeight: "bold",
          tag: [buildModuleSummaryTag(summaryText, phaseFilter, isNarrowFocus && !hasPhaseMatch)],
        },
        children: itemNodes,
      };
    });

    // 所有展开模式均保持层级节点展开，让左侧 p1/p2 收起的模块卡片与右侧 p0 展开的模块形成自然平衡
    const tierExpand = true;
    return {
      data: {
        uid: tier.id,
        text: `${tier.code} ${tier.name}`,
        expand: tierExpand,
        dir: tier.id === "p0" ? "right" : "left",
        fillColor: tierStyle.fillColor,
        borderColor: tierStyle.borderColor,
        borderWidth: 1.5,
        color: tierStyle.color,
      },
      children: moduleNodes,
    };
  });

  return {
    data: {
      uid: "root",
      text: doc.project.title,
      expand: true,
      note: doc.project.subtitle,
    },
    children: tierNodes,
  };
}

function normalizeNodeText(node: MindMapNodeData | undefined): string {
  const raw = node?.data?.text;
  if (typeof raw !== "string") return "";
  const plain = node?.data?.richText
    ? raw
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
    : raw;
  return plain.replace(/\s*\r?\n\s*/g, " ").trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripModuleCodePrefix(text: string, knownCode?: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  if (knownCode) {
    const exactMatch = new RegExp(`^${escapeRegExp(knownCode)}\\s+(.+)$`);
    const matched = trimmed.match(exactMatch);
    if (matched) return matched[1].trim();
    if (trimmed === knownCode) return "";
  }
  const genericMatch = trimmed.match(/^M\d+\s+(.+)$/i);
  if (genericMatch) return genericMatch[1].trim();
  return trimmed;
}

function makeUniqueId(kind: "module" | "item", usedIds: Set<string>): string {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    let suffix = "";
    if (typeof globalThis.crypto?.getRandomValues === "function") {
      const bytes = globalThis.crypto.getRandomValues(new Uint32Array(4));
      suffix = Array.from(bytes, (word) => word.toString(16).padStart(8, "0")).join("");
    } else {
      suffix = `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
    }
    const candidate = `${kind}-${suffix}`;
    if (!usedIds.has(candidate)) {
      usedIds.add(candidate);
      return candidate;
    }
  }
  const fallback = `${kind}-${Date.now()}-${usedIds.size}`;
  usedIds.add(fallback);
  return fallback;
}

function nextCode(
  codes: string[],
  prefix: string,
  minimum: number,
  digits: number,
): string {
  let next = minimum;
  for (const code of codes) {
    if (!code.startsWith(prefix)) continue;
    const suffix = code.slice(prefix.length);
    if (/^\d+$/.test(suffix)) {
      next = Math.max(next, Number(suffix) + 1);
    }
  }
  const allocated = prefix + String(next).padStart(digits, "0");
  codes.push(allocated);
  return allocated;
}

function resolveTierId(
  node: MindMapNodeData,
  doc: ScopeDocument,
): TierId | null {
  const uid = typeof node.data?.uid === "string" ? node.data.uid.trim() : "";
  const byUid = doc.tiers.find((tier) => tier.id === uid);
  if (byUid) return byUid.id;

  const text = normalizeNodeText(node);
  if (!text) return null;
  const lower = text.toLowerCase();
  for (const tier of doc.tiers) {
    const full = `${tier.code} ${tier.name}`.toLowerCase();
    if (
      lower === full ||
      lower === tier.name.toLowerCase() ||
      lower === tier.code.toLowerCase() ||
      lower === tier.id.toLowerCase() ||
      lower.startsWith(`${tier.code.toLowerCase()} `)
    ) {
      return tier.id;
    }
  }
  return null;
}

export function mindMapTreeToDoc(
  rootNode: MindMapNodeData,
  prevDoc: ScopeDocument,
): ScopeDocument {
  const rootTitle = normalizeNodeText(rootNode);
  const project = {
    ...prevDoc.project,
    title: rootTitle || prevDoc.project.title,
  };

  const prevModuleById = new Map<string, RequirementModule>();
  const prevItemById = new Map<string, RequirementItem>();
  for (const mod of prevDoc.modules) {
    prevModuleById.set(mod.id, mod);
    for (const item of mod.items) {
      prevItemById.set(item.id, item);
    }
  }

  const usedIds = new Set<string>(["root", ...prevDoc.tiers.map((t) => t.id)]);
  const usedModuleCodes: string[] = [];
  const usedItemCodes: string[] = [];
  const consumedModuleIds = new Set<string>();
  const consumedItemIds = new Set<string>();

  interface RawModuleEntry {
    tierId: TierId;
    node: MindMapNodeData;
  }

  const rawModules: RawModuleEntry[] = [];
  const level1Nodes = rootNode.children ?? [];

  for (const child of level1Nodes) {
    const matchedTierId = resolveTierId(child, prevDoc);
    if (matchedTierId) {
      for (const modNode of child.children ?? []) {
        rawModules.push({ tierId: matchedTierId, node: modNode });
      }
    } else {
      // 用户直接在根节点下新增非 Tier 节点，默认归入 p0 作为新模块
      rawModules.push({ tierId: "p0", node: child });
    }
  }

  // 预扫描树中保留下来的模块与条目编号，避免新生成编号与靠后节点的已有编号冲突
  const preReservedModIds = new Set<string>();
  const preReservedItemIds = new Set<string>();
  const scanItemSubtree = (nodes: MindMapNodeData[]) => {
    for (const node of nodes) {
      const uid = typeof node.data?.uid === "string" ? node.data.uid.trim() : "";
      if (uid && !preReservedItemIds.has(uid) && prevItemById.has(uid)) {
        preReservedItemIds.add(uid);
        usedItemCodes.push(prevItemById.get(uid)!.code);
      }
      if (node.children?.length) {
        scanItemSubtree(node.children);
      }
    }
  };
  for (const entry of rawModules) {
    const uid = typeof entry.node.data?.uid === "string" ? entry.node.data.uid.trim() : "";
    if (uid && !preReservedModIds.has(uid) && prevModuleById.has(uid)) {
      preReservedModIds.add(uid);
      usedModuleCodes.push(prevModuleById.get(uid)!.code);
    }
    scanItemSubtree(entry.node.children ?? []);
  }

  function claimId(kind: "module" | "item", rawUid: unknown): string {
    const uid = typeof rawUid === "string" ? rawUid.trim() : "";
    if (uid && !usedIds.has(uid)) {
      usedIds.add(uid);
      return uid;
    }
    return makeUniqueId(kind, usedIds);
  }

  function collectItems(
    nodes: MindMapNodeData[],
    parentPrefix: string | null,
    target: RequirementItem[],
    tierId: TierId,
  ) {
    for (const node of nodes) {
      const rawText = normalizeNodeText(node);
      const baseTitle = rawText || "未命名需求";
      const title =
        parentPrefix && !baseTitle.startsWith(`${parentPrefix} · `)
          ? `${parentPrefix} · ${baseTitle}`
          : baseTitle;

      const rawUid = typeof node.data?.uid === "string" ? node.data.uid.trim() : "";
      const prevItem =
        rawUid && !consumedItemIds.has(rawUid) ? prevItemById.get(rawUid) : undefined;
      const prevMod = !prevItem && rawUid ? prevModuleById.get(rawUid) : undefined;
      const id = claimId("item", rawUid);

      if (prevItem) {
        consumedItemIds.add(rawUid);
        const phase = isPhaseId(prevItem.phase) ? prevItem.phase : defaultPhaseForTier(tierId);
        target.push({
          ...prevItem,
          id,
          title,
          phase,
          included: phase !== "none",
        });
      } else {
        const phase = defaultPhaseForTier(tierId);
        target.push({
          id,
          code: nextCode(usedItemCodes, "REQ-", 1, 3),
          title,
          phase,
          included: phase !== "none",
          desc: prevMod?.desc ?? "",
          acceptance: "",
          clientNote: "",
        });
      }

      if (node.children && node.children.length > 0) {
        collectItems(node.children, title, target, tierId);
      }
    }
  }

  const modules: RequirementModule[] = rawModules.map(({ tierId, node }) => {
    const rawUid = typeof node.data?.uid === "string" ? node.data.uid.trim() : "";
    const prevMod =
      rawUid && !consumedModuleIds.has(rawUid) ? prevModuleById.get(rawUid) : undefined;
    const prevItemAsMod = !prevMod && rawUid ? prevItemById.get(rawUid) : undefined;

    if (prevMod) {
      consumedModuleIds.add(rawUid);
      const id = claimId("module", rawUid);
      const rawText = normalizeNodeText(node);
      const strippedTitle = stripModuleCodePrefix(rawText, prevMod.code);
      const items: RequirementItem[] = [];
      collectItems(node.children ?? [], null, items, tierId);
      return {
        id,
        tierId,
        code: prevMod.code,
        title: strippedTitle || prevMod.title,
        desc: prevMod.desc,
        items,
      };
    }

    const id = prevItemAsMod ? makeUniqueId("module", usedIds) : claimId("module", rawUid);
    const rawText = normalizeNodeText(node);
    const strippedTitle = stripModuleCodePrefix(rawText);
    const items: RequirementItem[] = [];
    if (prevItemAsMod && !consumedItemIds.has(prevItemAsMod.id)) {
      consumedItemIds.add(prevItemAsMod.id);
      const preservedId = usedIds.has(prevItemAsMod.id)
        ? makeUniqueId("item", usedIds)
        : (() => {
            usedIds.add(prevItemAsMod.id);
            return prevItemAsMod.id;
          })();
      items.push({ ...prevItemAsMod, id: preservedId });
    }
    collectItems(node.children ?? [], null, items, tierId);

    return {
      id,
      tierId,
      code: nextCode(usedModuleCodes, "M", 1, 2),
      title: strippedTitle || prevItemAsMod?.title || "新功能模块",
      desc: prevItemAsMod?.desc ?? "",
      items,
    };
  });

  return {
    schemaVersion: prevDoc.schemaVersion,
    project,
    tiers: prevDoc.tiers,
    modules,
  };
}

export function computeDocFingerprint(
  doc: ScopeDocument,
  internalPlugin?: InternalPlugin,
  phaseFilter: MindMapPhaseFilter = "phase1_2_3",
): string {
  const getNodeTags = internalPlugin?.getNodeTags;
  return JSON.stringify({
    schemaVersion: doc.schemaVersion,
    phaseFilter,
    project: doc.project,
    tiers: doc.tiers,
    modules: doc.modules.map((mod) => ({
      id: mod.id,
      tierId: mod.tierId,
      code: mod.code,
      title: mod.title,
      desc: mod.desc,
      items: mod.items.map((item) => ({
        id: item.id,
        code: item.code,
        title: item.title,
        phase: item.phase,
        included: item.included,
        desc: item.desc,
        acceptance: item.acceptance,
        clientNote: item.clientNote,
        tags: getNodeTags ? getNodeTags(item) : null,
      })),
    })),
  });
}
