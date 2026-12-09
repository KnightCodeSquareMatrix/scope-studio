import type { RequirementTier, ScopeDocument } from "../types/scope";
import { readBusinessDocument } from "./store";

export interface RemoteDocPayload {
  doc: ScopeDocument;
  updatedAt: string;
  revision: number;
}

export function readRemoteEnvelope(value: unknown) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("缺少响应对象");
  const payload = value as Record<string, unknown>;
  const { updatedAt, revision } = payload;
  if (typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt)) ||
      typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) {
    throw new Error("保存时间或版本号无效");
  }
  return { payload, updatedAt, revision };
}

export function requestRemotePayload<T>(
  url: string, label: string, parse: (value: unknown) => T,
): Promise<T | null>;
export function requestRemotePayload<T>(
  url: string, label: string, parse: (value: unknown) => T, body: object,
): Promise<T>;
export async function requestRemotePayload<T>(
  url: string, label: string, parse: (value: unknown) => T, body?: object,
): Promise<T | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  let response: Response | undefined;
  try {
    response = await fetch(url, body === undefined
      ? { cache: "no-store", signal: controller.signal }
      : { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        signal: controller.signal });
    const isJson = response.headers.get("content-type")?.toLowerCase().includes("application/json");
    if (body === undefined && response.status === 404) return null;
    if (!response.ok) {
      const errorBody = isJson ? await response.json().catch(() => null) : null;
      const message = typeof errorBody?.error === "string" ? errorBody.error : "服务器拒绝了请求";
      throw new Error(message);
    }
    if (!isJson) {
      if (body === undefined) return null;
      throw new Error("服务器未返回 JSON");
    }
    return parse(await response.json());
  } catch (error) {
    const status = response ? "（HTTP " + response.status + "）" : "";
    const reason = controller.signal.aborted ? "请求超时" :
      response ? (error instanceof Error ? error.message : "响应无效") : "连接服务器失败";
    throw new Error(label + "失败" + status + "：" + reason);
  } finally {
    clearTimeout(timeout);
  }
}

function readDocPayload(value: unknown): RemoteDocPayload {
  const { payload, updatedAt, revision } = readRemoteEnvelope(value);
  const { doc } = payload;
  if (typeof doc !== "object" || doc === null || !("schemaVersion" in doc) ||
      typeof doc.schemaVersion !== "string" || !doc.schemaVersion || !("tiers" in doc) || !Array.isArray(doc.tiers)) {
    throw new Error("响应缺少有效的范围文档");
  }
  const seen = new Set<string>();
  const tiers = doc.tiers.map((tier: unknown): RequirementTier => {
    if (typeof tier !== "object" || tier === null) throw new Error("文档优先级无效");
    const { id, code, name, stage, desc } = tier as Record<string, unknown>;
    if ((id !== "p0" && id !== "p1" && id !== "p2") || seen.has(id) || typeof code !== "string" ||
        typeof name !== "string" || typeof stage !== "string" || typeof desc !== "string") {
      throw new Error("文档优先级无效");
    }
    seen.add(id);
    return { id, code, name, stage, desc };
  });
  return { doc: readBusinessDocument(doc, { schemaVersion: doc.schemaVersion, tiers }), updatedAt, revision };
}

export async function loadRemoteDoc(): Promise<RemoteDocPayload | null> {
  return requestRemotePayload("./api/doc", "读取范围文档", readDocPayload);
}

export async function saveRemoteDoc(doc: ScopeDocument, expectedRevision?: number): Promise<RemoteDocPayload> {
  return requestRemotePayload(
    "./api/doc",
    "保存范围文档",
    readDocPayload,
    expectedRevision === undefined ? { doc } : { doc, expectedRevision },
  );
}
