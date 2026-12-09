import { useCallback, useEffect, useRef, useState } from "react";
import { defaultPhaseForTier, isPhaseId } from "./phases";
import type {
  InternalItemMeta,
  InternalOverlay,
  PhaseId,
  RequirementItem,
  RequirementModule,
  ScopeDocument,
  TierId,
} from "../types/scope";

export type SelectedTarget =
  | { kind: "project" }
  | { kind: "tier"; tierId: TierId }
  | { kind: "module"; moduleId: string }
  | { kind: "item"; itemId: string }
  | null;

type Snapshot = { doc: ScopeDocument; internalMap: Record<string, InternalItemMeta> };
type History = { past: Snapshot[]; current: Snapshot; future: Snapshot[] };
const historyLimit = 40;
const projectFields = ["title", "subtitle", "version", "clientName", "updatedAt"] as const;
const moduleFields = ["id", "code", "title", "desc"] as const;
const itemFields = [...moduleFields, "acceptance", "clientNote"] as const;

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("范围文件包含无效对象");
  }
  return value as Record<string, unknown>;
}

function strings<K extends string>(value: Record<string, unknown>, fields: readonly K[]) {
  const result = {} as Record<K, string>;
  for (const field of fields) {
    const text = value[field];
    if (typeof text !== "string") throw new Error("范围文件字段无效：" + field);
    result[field] = text;
  }
  return result;
}

export function readBusinessDocument(value: unknown, basis: Pick<ScopeDocument, "schemaVersion" | "tiers">): ScopeDocument {
  const incoming = record(value);
  if (incoming.schemaVersion !== undefined && incoming.schemaVersion !== basis.schemaVersion) {
    throw new Error("范围文件版本不兼容");
  }
  const project = strings(record(incoming.project), projectFields);
  if (!Array.isArray(incoming.modules)) throw new Error("范围文件缺少模块列表");
  const tierIds = new Set(basis.tiers.map((tier) => tier.id));
  const ids = new Set<string>(["root", ...tierIds]);
  function claimId(id: string) {
    if (!id.trim() || ids.has(id)) throw new Error("范围文件含有空白、保留或重复的编号");
    ids.add(id);
  }
  const modules = incoming.modules.map((value): RequirementModule => {
    const raw = record(value);
    const fields = strings(raw, moduleFields);
    claimId(fields.id);
    const tierId = raw.tierId;
    if ((tierId !== "p0" && tierId !== "p1" && tierId !== "p2") || !tierIds.has(tierId)) {
      throw new Error("范围文件中的模块优先级无效");
    }
    if (!Array.isArray(raw.items)) throw new Error("范围文件中的模块缺少需求列表");
    const items = raw.items.map((value): RequirementItem => {
      const item = record(value);
      const fields = strings(item, itemFields);
      claimId(fields.id);
      if (typeof item.included !== "boolean") throw new Error("范围文件中的纳入状态无效");
      let phase: PhaseId = item.included ? defaultPhaseForTier(tierId) : "none";
      if ("phase" in item) {
        if (!isPhaseId(item.phase)) throw new Error("范围文件中的规划期数无效");
        phase = item.phase;
      }
      return { ...fields, phase, included: phase !== "none" };
    });
    return { ...fields, tierId, items };
  });
  return { schemaVersion: basis.schemaVersion, tiers: basis.tiers, project, modules };
}

function readSaved<T>(key: string, fallback: T, read: (value: unknown) => T, previousKey?: string): T {
  try {
    const storage = globalThis.localStorage;
    const saved = storage?.getItem(key) ?? (previousKey ? storage?.getItem(previousKey) : null);
    return saved == null ? fallback : read(JSON.parse(saved));
  } catch {
    return fallback;
  }
}

function sanitizeLocalInternalMap(value: unknown, fallback: Record<string, InternalItemMeta>): Record<string, InternalItemMeta> {
  if (import.meta.env.MODE === "client" && import.meta.env.PROD) return fallback;
  try {
    const raw = record(value);
    const cleaned: Record<string, InternalItemMeta> = {};
    for (const [id, entry] of Object.entries(raw)) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
      const { source, baseRef, effortDays, vendorNote } = entry as Record<string, unknown>;
      if (
        (source === "reuse" || source === "adapt" || source === "new") &&
        typeof baseRef === "string" &&
        typeof effortDays === "number" &&
        Number.isFinite(effortDays) &&
        effortDays >= 0 &&
        typeof vendorNote === "string"
      ) {
        cleaned[id] = { source, baseRef, effortDays, vendorNote };
      }
    }
    return Object.keys(cleaned).length > 0 ? cleaned : fallback;
  } catch {
    return fallback;
  }
}

function phaseForInclusion(phase: PhaseId, tierId: TierId, included: boolean): PhaseId {
  if (!included) return "none";
  return phase === "none" ? defaultPhaseForTier(tierId) : phase;
}

function sameItem(a: RequirementItem, b: RequirementItem): boolean {
  return (
    a.phase === b.phase &&
    a.included === b.included &&
    itemFields.every((field) => a[field] === b[field])
  );
}

function makeId(kind: "module" | "item"): string {
  const bytes = crypto.getRandomValues(new Uint32Array(4));
  const suffix = Array.from(bytes, (word) => word.toString(16).padStart(8, "0")).join("");
  return kind + "-" + suffix;
}

function nextCode(codes: string[], prefix: string, minimum: number, digits: number) {
  let next = minimum;
  for (const code of codes) {
    if (!code.startsWith(prefix)) continue;
    const suffix = code.slice(prefix.length);
    if (/^\d+$/.test(suffix)) next = Math.max(next, Number(suffix) + 1);
  }
  return prefix + String(next).padStart(digits, "0");
}

function indexItems(doc: ScopeDocument) {
  return new Map(doc.modules.flatMap((module) =>
    module.items.map((item) => [item.id, { moduleId: module.id, item }] as const),
  ));
}

export function isSameDocument(a: ScopeDocument, b: ScopeDocument): boolean {
  if (a === b) return true;
  if (a.schemaVersion !== b.schemaVersion) return false;
  if (projectFields.some((field) => a.project[field] !== b.project[field])) return false;
  if (a.tiers.length !== b.tiers.length) return false;
  for (let i = 0; i < a.tiers.length; i += 1) {
    const left = a.tiers[i];
    const right = b.tiers[i];
    if (left.id !== right.id || left.code !== right.code || left.name !== right.name ||
      left.stage !== right.stage || left.desc !== right.desc) {
      return false;
    }
  }
  if (a.modules.length !== b.modules.length) return false;
  for (let i = 0; i < a.modules.length; i += 1) {
    const left = a.modules[i];
    const right = b.modules[i];
    if (left.tierId !== right.tierId || moduleFields.some((field) => left[field] !== right[field])) {
      return false;
    }
    if (left.items.length !== right.items.length) return false;
    for (let j = 0; j < left.items.length; j += 1) {
      if (!sameItem(left.items[j], right.items[j])) return false;
    }
  }
  return true;
}

export function isSameInternalMap(
  a: Record<string, InternalItemMeta>,
  b: Record<string, InternalItemMeta>,
): boolean {
  if (import.meta.env.MODE === "client" && import.meta.env.PROD) return true;
  if (a === b) return true;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.hasOwn(b, key)) return false;
    const left = a[key];
    const right = b[key];
    if (
      left.source !== right.source ||
      left.baseRef !== right.baseRef ||
      left.effortDays !== right.effortDays ||
      left.vendorNote !== right.vendorNote
    ) {
      return false;
    }
  }
  return true;
}

export function useScopeStore(initialDoc: ScopeDocument, storageKey: string, initialOverlay?: InternalOverlay) {
  const metaKey = storageKey + "_internal_meta";
  const dirtyKey = storageKey + "_dirty";

  const readDirtyFlag = (): boolean => {
    try {
      return globalThis.localStorage?.getItem(dirtyKey) === "1";
    } catch {
      return false;
    }
  };

  const dirtyRef = useRef<boolean>(readDirtyFlag());

  const setLocalDraftDirty = useCallback((dirty: boolean) => {
    dirtyRef.current = dirty;
    try {
      if (dirty) globalThis.localStorage?.setItem(dirtyKey, "1");
      else globalThis.localStorage?.removeItem(dirtyKey);
    } catch {
      // 忽略隐私模式或存储配额异常
    }
  }, [dirtyKey]);

  const [history, setHistory] = useState<History>(() => {
    const hasPendingDraft = dirtyRef.current;
    return {
      past: [],
      current: {
        doc: hasPendingDraft
          ? readSaved(storageKey, initialDoc, (value) => readBusinessDocument(value, initialDoc))
          : initialDoc,
        internalMap: !(import.meta.env.MODE === "client" && import.meta.env.PROD) && initialOverlay
          ? hasPendingDraft
            ? readSaved(
                metaKey,
                initialOverlay.items,
                (value) => sanitizeLocalInternalMap(value, initialOverlay.items),
              )
            : initialOverlay.items
          : {},
      },
      future: [],
    };
  });
  const latest = useRef(history);
  const [selected, setSelected] = useState<SelectedTarget>(null);
  const { doc, internalMap } = history.current;

  useEffect(() => {
    try {
      globalThis.localStorage?.setItem(storageKey, JSON.stringify(doc));
    } catch {
      // 忽略隐私模式或存储配额异常
    }
  }, [doc, storageKey]);

  useEffect(() => {
    if ((import.meta.env.MODE === "client" && import.meta.env.PROD) || !initialOverlay) return;
    try {
      globalThis.localStorage?.setItem(metaKey, JSON.stringify(internalMap));
    } catch {
      // 忽略隐私模式或存储配额异常
    }
  }, [initialOverlay, internalMap, metaKey]);

  function changeHistory(next: History) {
    latest.current = next;
    setHistory(next);
    setSelected((target) => {
      if (target?.kind === "module" && !next.current.doc.modules.some(({ id }) => id === target.moduleId)) {
        return null;
      }
      if (target?.kind === "item" && !indexItems(next.current.doc).has(target.itemId)) return null;
      return target;
    });
  }

  function commit(patch: Partial<Snapshot>) {
    setLocalDraftDirty(true);
    const { past, current } = latest.current;
    changeHistory({ past: [...past, current].slice(-historyLimit), current: { ...current, ...patch }, future: [] });
  }

  function undo() {
    const { past, current, future } = latest.current;
    const previous = past.at(-1);
    if (previous) {
      setLocalDraftDirty(true);
      changeHistory({ past: past.slice(0, -1), current: previous, future: [current, ...future] });
    }
  }

  function redo() {
    const { past, current, future } = latest.current;
    const next = future[0];
    if (next) {
      setLocalDraftDirty(true);
      changeHistory({ past: [...past, current], current: next, future: future.slice(1) });
    }
  }

  function updateProject(patch: Partial<ScopeDocument["project"]>) {
    const current = latest.current.current.doc;
    commit({ doc: { ...current, project: { ...current.project, ...patch } } });
  }

  function updateModules(modules: RequirementModule[]) {
    commit({ doc: { ...latest.current.current.doc, modules } });
  }

  function addModule(tierId: TierId, title = "新模块"): string {
    const current = latest.current.current.doc;
    if (!current.tiers.some(({ id }) => id === tierId)) throw new Error("目标优先级不存在");
    const id = makeId("module");
    const code = nextCode(current.modules.map((module) => module.code), "M", 1, 2);
    updateModules([...current.modules, { id, tierId, code, title, desc: "", items: [] }]);
    return id;
  }

  function updateModule(moduleId: string, patch: Partial<RequirementModule>) {
    const current = latest.current.current.doc;
    if (!current.modules.some(({ id }) => id === moduleId)) return;
    const modules = current.modules.map((module) =>
      module.id === moduleId ? { ...module, ...patch, id: moduleId } : module,
    );
    commit({ doc: readBusinessDocument({ ...current, modules }, current) });
  }

  function deleteModule(moduleId: string) {
    const current = latest.current.current.doc;
    const modules = current.modules.filter(({ id }) => id !== moduleId);
    if (modules.length !== current.modules.length) updateModules(modules);
  }

  function addItem(moduleId: string, partial?: Partial<RequirementItem>): string {
    const current = latest.current.current.doc;
    const module = current.modules.find(({ id }) => id === moduleId);
    if (!module) throw new Error("目标模块不存在");
    const id = makeId("item");
    const code = nextCode(current.modules.flatMap(({ items }) => items.map((item) => item.code)), "REQ-", 1, 3);
    const phase = partial?.phase ?? phaseForInclusion("none", module.tierId, partial?.included !== false);
    const item = {
      title: "新需求", desc: "", acceptance: "", clientNote: "", ...partial, id, code,
      phase, included: phase !== "none",
    };
    updateModule(moduleId, { items: [...module.items, item] });
    return id;
  }

  function updateItem(itemId: string, patch: Partial<RequirementItem>) {
    const current = latest.current.current.doc;
    const module = current.modules.find(({ items }) => items.some(({ id }) => id === itemId));
    if (!module) return;
    const items = module.items.map((item) => {
      if (item.id !== itemId) return item;
      const phase = patch.phase ?? phaseForInclusion(item.phase, module.tierId, patch.included ?? item.included);
      return { ...item, ...patch, id: itemId, phase, included: phase !== "none" };
    });
    updateModule(module.id, { items });
  }

  function moveItem(itemId: string, targetModuleId: string) {
    const current = latest.current.current.doc;
    const source = indexItems(current).get(itemId);
    if (!source || source.moduleId === targetModuleId) return;
    if (!current.modules.some(({ id }) => id === targetModuleId)) throw new Error("目标模块不存在");
    updateModules(current.modules.map((module) => {
      if (module.id === source.moduleId) return { ...module, items: module.items.filter(({ id }) => id !== itemId) };
      if (module.id === targetModuleId) return { ...module, items: [...module.items, source.item] };
      return module;
    }));
  }

  function deleteItem(itemId: string) {
    const current = latest.current.current.doc;
    const module = current.modules.find(({ items }) => items.some(({ id }) => id === itemId));
    if (module) updateModule(module.id, { items: module.items.filter(({ id }) => id !== itemId) });
  }

  function toggleItemIncluded(itemId: string, included?: boolean) {
    const entry = indexItems(latest.current.current.doc).get(itemId);
    if (entry) batchSetIncluded([itemId], included ?? !entry.item.included);
  }

  function toggleModuleIncluded(moduleId: string, included?: boolean) {
    const module = latest.current.current.doc.modules.find(({ id }) => id === moduleId);
    if (!module?.items.length) return;
    const next = included ?? !module.items.every((item) => item.included);
    batchSetIncluded(module.items.map(({ id }) => id), next);
  }

  function replaceDocument(nextDoc: ScopeDocument) {
    const current = latest.current.current.doc;
    const normalized = readBusinessDocument(nextDoc, current);
    if (isSameDocument(current, normalized)) return;
    commit({ doc: normalized });
  }

  function hydrateRemote(nextDoc: ScopeDocument, nextMetadata?: Snapshot["internalMap"]): void {
    setLocalDraftDirty(false);
    const { current } = latest.current;
    const next = {
      ...current,
      doc: readBusinessDocument(nextDoc, { schemaVersion: nextDoc.schemaVersion, tiers: nextDoc.tiers }),
    };
    if (initialOverlay && nextMetadata !== undefined) next.internalMap = nextMetadata;
    changeHistory({ past: [], current: next, future: [] });
  }

  function syncSavedDoc(nextDoc: ScopeDocument): void {
    const { past, current, future } = latest.current;
    const normalized = readBusinessDocument(nextDoc, { schemaVersion: nextDoc.schemaVersion, tiers: nextDoc.tiers });
    changeHistory({ past, current: { ...current, doc: normalized }, future });
  }

  function changeItemPhases(selectPhase: (item: RequirementItem, module: RequirementModule) => PhaseId) {
    const current = latest.current.current.doc;
    let changed = false;
    const modules = current.modules.map((module) => {
      let moduleChanged = false;
      const items = module.items.map((item) => {
        const phase = selectPhase(item, module);
        if (phase === item.phase) return item;
        if (!isPhaseId(phase)) throw new Error("规划期数无效");
        moduleChanged = true;
        return { ...item, phase, included: phase !== "none" };
      });
      if (!moduleChanged) return module;
      changed = true;
      return { ...module, items };
    });
    if (changed) updateModules(modules);
  }

  function batchSetIncluded(itemIds: string[], included: boolean) {
    const ids = new Set(itemIds);
    changeItemPhases((item, module) => ids.has(item.id)
      ? phaseForInclusion(item.phase, module.tierId, included)
      : item.phase);
  }

  function batchSetPhase(itemIds: string[], phase: PhaseId) {
    const ids = new Set(itemIds);
    changeItemPhases((item) => ids.has(item.id) ? phase : item.phase);
  }

  function setItemPhase(itemId: string, phase: PhaseId) {
    batchSetPhase([itemId], phase);
  }

  function setModulePhase(moduleId: string, phase: PhaseId) {
    changeItemPhases((item, module) => module.id === moduleId ? phase : item.phase);
  }

  function setTierPhase(tierId: TierId, phase: PhaseId) {
    changeItemPhases((item, module) => module.tierId === tierId ? phase : item.phase);
  }

  function updateInternalMeta(itemId: string, patch: Partial<InternalItemMeta>) {
    // Vite removes the evaluation defaults from the public production bundle.
    if (import.meta.env.MODE === "client" && import.meta.env.PROD) return;
    const current = latest.current.current;
    if (!initialOverlay || !indexItems(current.doc).has(itemId)) return;
    const previous: InternalItemMeta = Object.hasOwn(current.internalMap, itemId)
      ? current.internalMap[itemId]
      : initialOverlay.emptyItem;
    commit({ internalMap: { ...current.internalMap, [itemId]: { ...previous, ...patch } } });
  }

  function exportJsonText(): string {
    return JSON.stringify(latest.current.current.doc, null, 2);
  }

  function importExternalJson(jsonText: string) {
    const current = latest.current.current;
    const imported = readBusinessDocument(JSON.parse(jsonText), current.doc);
    const before = indexItems(current.doc);
    let addedCount = 0;
    let updatedCount = 0;
    let scopeChangedCount = 0;
    let missingEvaluationCount = 0;
    for (const [id, { moduleId, item }] of indexItems(imported)) {
      const existing = before.get(id);
      if (!existing) {
        addedCount += 1;
        if (!Object.hasOwn(current.internalMap, id)) missingEvaluationCount += 1;
      } else if (existing.moduleId !== moduleId || !sameItem(existing.item, item)) {
        updatedCount += 1;
        if (
          existing.item.title !== item.title ||
          existing.item.desc !== item.desc ||
          existing.item.acceptance !== item.acceptance
        ) {
          scopeChangedCount += 1;
        }
      }
    }
    commit({ doc: imported });
    return initialOverlay
      ? { addedCount, updatedCount, scopeChangedCount, missingEvaluationCount }
      : { addedCount, updatedCount, scopeChangedCount };
  }

  function resetDefault() {
    commit({ doc: initialDoc, internalMap: initialOverlay?.items ?? {} });
    setSelected(null);
  }

  const isLocalDraftDirty = useCallback(() => dirtyRef.current, []);
  const clearLocalDraftDirty = useCallback(() => setLocalDraftDirty(false), [setLocalDraftDirty]);

  return {
    doc, internalMap, canUndo: history.past.length > 0, canRedo: history.future.length > 0,
    selected, setSelected, undo, redo, updateProject, addModule, updateModule, deleteModule,
    addItem, updateItem, moveItem, deleteItem, toggleItemIncluded, toggleModuleIncluded,
    replaceDocument, hydrateRemote, syncSavedDoc, batchSetIncluded, setItemPhase, batchSetPhase, setModulePhase, setTierPhase,
    updateInternalMeta, exportJsonText, importExternalJson, resetDefault,
    isLocalDraftDirty, clearLocalDraftDirty,
  };
}
