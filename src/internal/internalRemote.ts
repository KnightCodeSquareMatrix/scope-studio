import type { InternalItemMeta } from "./internalXlsxPlugin";
import { readRemoteEnvelope, requestRemotePayload } from "../lib/remoteStorage";

export interface RemoteInternalPayload {
  internalMap: Record<string, InternalItemMeta>;
  updatedAt: string;
  revision: number;
}

function readInternalPayload(value: unknown): RemoteInternalPayload {
  const { payload, updatedAt, revision } = readRemoteEnvelope(value);
  const { internalMap } = payload;
  if (typeof internalMap !== "object" || internalMap === null || Array.isArray(internalMap)) {
    throw new Error("响应缺少有效的内部评估");
  }
  const entries = Object.entries(internalMap);
  if (!entries.length) throw new Error("内部评估不能为空");
  const map = Object.fromEntries(entries.map(([id, meta]: [string, unknown]): [string, InternalItemMeta] => {
    if (typeof meta !== "object" || meta === null) throw new Error("内部评估条目无效");
    const { source, baseRef, effortDays, vendorNote } = meta as Record<string, unknown>;
    if ((source !== "reuse" && source !== "adapt" && source !== "new") || typeof baseRef !== "string" ||
        typeof effortDays !== "number" || !Number.isFinite(effortDays) || effortDays < 0 ||
        typeof vendorNote !== "string") {
      throw new Error("内部评估条目无效");
    }
    return [id, { source, baseRef, effortDays, vendorNote }];
  }));
  return { internalMap: map, updatedAt, revision };
}

export async function loadRemoteInternalMeta(): Promise<RemoteInternalPayload | null> {
  return requestRemotePayload("./api/internal", "读取内部评估", readInternalPayload);
}

export async function saveRemoteInternalMeta(
  internalMap: Record<string, InternalItemMeta>,
  expectedRevision?: number,
): Promise<{ updatedAt: string; revision: number }> {
  return requestRemotePayload("./api/internal", "保存内部评估", (value) => {
    const { updatedAt, revision } = readRemoteEnvelope(value);
    return { updatedAt, revision };
  }, expectedRevision === undefined ? { internalMap } : { internalMap, expectedRevision });
}
