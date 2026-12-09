import { createServer } from "node:http";
import { mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

function slug(name) {
  const value = process.env[name];
  if (!value || /[^a-zA-Z0-9_-]/.test(value)) throw new Error(name + " 无效或缺失");
  return value;
}

const clientSlug = slug("CLIENT_SLUG");
const internalSlug = slug("INTERNAL_SLUG");
if (clientSlug === internalSlug) throw new Error("CLIENT_SLUG 与 INTERNAL_SLUG 必须不同");
const clientRoute = "/r/" + clientSlug;
const internalRoute = "/r/" + internalSlug;
const configuredPath = (name, fallback) => path.resolve(process.env[name] ?? path.join(import.meta.dirname, fallback));
const clientDist = configuredPath("CLIENT_DIST_DIR", "../dist-client");
const internalDist = configuredPath("INTERNAL_DIST_DIR", "../dist-internal");
const dataDir = path.resolve(process.env.DATA_DIR ?? "./data");
const historyDir = path.join(dataDir, "history");
const bodyLimit = 2 * 1024 * 1024;
const projectFields = ["title", "subtitle", "version", "clientName", "updatedAt"];
const moduleFields = ["id", "code", "title", "desc"];
const itemFields = [...moduleFields, "acceptance", "clientNote"];
const tierFields = ["id", "code", "name", "stage", "desc"];
const defaultPhases = { p0: "phase1", p1: "phase2", p2: "phase3" };
const phases = new Set([...Object.values(defaultPhases), "none"]);

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function record(value) {
  if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
    throw httpError(400, "请求数据包含无效对象");
  }
  return value;
}

function strings(value, fields) {
  return Object.fromEntries(fields.map((field) => {
    if (typeof value[field] !== "string") throw httpError(400, "范围文件字段无效：" + field);
    return [field, value[field]];
  }));
}

function documentBasis(doc) {
  record(doc);
  if (typeof doc.schemaVersion !== "string" || !doc.schemaVersion || !Array.isArray(doc.tiers)) {
    throw httpError(400, "范围文件版本或优先级列表无效");
  }
  const tiers = doc.tiers.map((tier) => strings(record(tier), tierFields));
  const tierIds = new Set(tiers.map(({ id }) => id));
  if (tierIds.size !== tiers.length || tiers.some(({ id }) => !Object.hasOwn(defaultPhases, id))) {
    throw httpError(400, "范围文件优先级无效或重复");
  }
  return { schemaVersion: doc.schemaVersion, tiers };
}

function sanitizeBusinessDoc(incoming, basisDoc) {
  record(incoming);
  const { schemaVersion } = basisDoc;
  if (incoming.schemaVersion !== undefined && incoming.schemaVersion !== schemaVersion) {
    throw httpError(400, "范围文件版本不兼容");
  }
  const tiers = Array.isArray(incoming.tiers)
    ? documentBasis({ schemaVersion, tiers: incoming.tiers }).tiers
    : basisDoc.tiers;
  const project = strings(record(incoming.project), projectFields);
  if (!Array.isArray(incoming.modules)) throw httpError(400, "范围文件缺少模块列表");
  const tierIds = new Set(tiers.map(({ id }) => id));
  const ids = new Set(["root", ...tierIds]);
  function claimId(id) {
    if (!id.trim() || ids.has(id)) throw httpError(400, "范围文件含有空白、保留或重复的编号");
    ids.add(id);
  }
  const modules = incoming.modules.map((raw) => {
    const fields = strings(record(raw), moduleFields);
    claimId(fields.id);
    const { tierId } = raw;
    if (!tierIds.has(tierId)) throw httpError(400, "范围文件中的模块优先级无效");
    if (!Array.isArray(raw.items)) throw httpError(400, "范围文件中的模块缺少需求列表");
    const items = raw.items.map((item) => {
      const fields = strings(record(item), itemFields);
      claimId(fields.id);
      if (typeof item.included !== "boolean") throw httpError(400, "范围文件中的纳入状态无效");
      const phase = Object.hasOwn(item, "phase") ? item.phase : (item.included ? defaultPhases[tierId] : "none");
      if (!phases.has(phase)) throw httpError(400, "范围文件中的规划期数无效");
      return { ...fields, phase, included: phase !== "none" };
    });
    return { ...fields, tierId, items };
  });
  return { schemaVersion, project, tiers, modules };
}

function sanitizeInternalMap(incoming) {
  const entries = Object.entries(record(incoming));
  if (!entries.length) throw httpError(400, "内部评估不能为空");
  return Object.fromEntries(entries.map(([id, value]) => {
    const { source, baseRef, effortDays, vendorNote } = record(value);
    if (!["reuse", "adapt", "new"].includes(source) || typeof baseRef !== "string" ||
        !Number.isFinite(effortDays) || effortDays < 0 || typeof vendorNote !== "string") {
      throw httpError(400, "内部评估条目字段无效");
    }
    return [id, { source, baseRef, effortDays, vendorNote }];
  }));
}

const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
async function atomicWrite(file, value) {
  const temp = path.join(path.dirname(file), ".tmp-" + randomUUID());
  try {
    await writeFile(temp, JSON.stringify(value, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

async function openStore(filename, prefix, key, sanitize, readSeed) {
  const file = path.join(dataDir, filename);
  let saved;
  try {
    saved = record(await readJson(file));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    const value = await readSeed();
    saved = { [key]: sanitize(value, value), updatedAt: new Date().toISOString(), revision: 1 };
    await atomicWrite(file, saved);
    return { key, file, prefix, current: saved, sanitize };
  }
  const { updatedAt, revision } = saved;
  if (typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt)) ||
      !Number.isSafeInteger(revision) || revision < 1) {
    throw new Error(filename + " 的保存时间或版本号无效");
  }
  const current = { [key]: sanitize(saved[key], saved[key]), updatedAt, revision };
  return { key, file, prefix, current, sanitize };
}

await mkdir(historyDir, { recursive: true });
const docs = await openStore("doc.json", "doc", "doc",
  (value, basis) => sanitizeBusinessDoc(value, documentBasis(basis)),
  () => readJson(configuredPath("SEED_DOC_PATH", "../src/data/requirements.json")),
);
const internal = await openStore("internal-meta.json", "internal", "internalMap", sanitizeInternalMap, async () =>
  record(await readJson(configuredPath("SEED_OVERLAY_PATH", "../src/data/reuse-overlay.json"))).items,
);

let writes = Promise.resolve();
function enqueueWrite(store, value, expectedRevision) {
  const write = writes.then(async () => {
    const { current, key, prefix, file, sanitize } = store;
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
      throw httpError(400, "缺少有效的版本基准 expectedRevision");
    }
    if (expectedRevision !== current.revision) {
      throw httpError(409, "服务器已有更新版本，请刷新页面同步后再保存");
    }
    const cleaned = sanitize(value, current[key]);
    const previousTime = Date.parse(current.updatedAt);
    const next = { [key]: cleaned, updatedAt: new Date(Math.max(Date.now(), previousTime + 1)).toISOString(),
      revision: current.revision + 1 };
    await atomicWrite(path.join(historyDir, prefix + "-" + previousTime + ".json"), current);
    const backups = (await readdir(historyDir))
      .filter((name) => name.startsWith(prefix + "-") && /^\d+\.json$/.test(name.slice(prefix.length + 1)))
      .sort((left, right) => Number(left.slice(prefix.length + 1, -5)) - Number(right.slice(prefix.length + 1, -5)));
    for (const name of backups.slice(0, -30)) await rm(path.join(historyDir, name));
    await atomicWrite(file, next);
    store.current = next;
    return next;
  });
  writes = write.catch(() => {});
  return write;
}

async function readBody(req) {
  if (Number(req.headers["content-length"]) > bodyLimit) throw httpError(413, "请求体超过 2 MB");
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > bodyLimit) throw httpError(413, "请求体超过 2 MB");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw httpError(400, "请求体不是合法 JSON");
  }
}

function json(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
}

const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};
const within = (root, file) => file.startsWith(root.endsWith(path.sep) ? root : root + path.sep);

async function serveStatic(res, root, relative, method) {
  const file = path.resolve(root, relative || "index.html");
  if (!within(root, file)) return false;
  try {
    const [actualRoot, actualFile] = await Promise.all([realpath(root), realpath(file)]);
    if (!within(actualRoot, actualFile) || !(await stat(actualFile)).isFile()) return false;
    const ext = path.extname(actualFile).toLowerCase();
    const body = method === "GET" ? await readFile(actualFile) : undefined;
    if (ext === ".html") res.setHeader("Cache-Control", "no-store");
    else if (relative.startsWith("assets/")) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.writeHead(200, { "Content-Type": mime[ext] ?? "application/octet-stream" });
    res.end(body);
    return true;
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "ELOOP"].includes(error?.code)) return false;
    throw error;
  }
}

async function handle(req, res) {
  // Keep the raw path so that URL normalization cannot remove traversal segments.
  const pathname = (req.url ?? "").split("?", 1)[0];
  if (pathname === "/healthz" && req.method === "GET") return json(res, 200, { ok: true });
  if (pathname.startsWith("/r/")) {
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
  }
  const route = [clientRoute, internalRoute].find((base) => pathname === base || pathname.startsWith(base + "/"));
  if (!route) return json(res, 404, { error: "Not Found" });
  if (pathname === route) {
    res.writeHead(302, { Location: route + "/", "Cache-Control": "no-store" });
    return res.end();
  }
  const raw = pathname.slice(route.length + 1);
  const isApi = (value) => value === "api" || value.startsWith("api/");
  if (isApi(raw)) res.setHeader("Cache-Control", "no-store");
  let relative;
  try {
    relative = decodeURIComponent(raw);
  } catch {
    return json(res, 404, { error: "Not Found" });
  }
  if (isApi(relative)) {
    res.setHeader("Cache-Control", "no-store");
    const store = raw === "api/doc" ? docs : (route === internalRoute && raw === "api/internal" ? internal : null);
    if (store && req.method === "GET") return json(res, 200, store.current);
    if (store && req.method === "PUT") {
      const value = record(await readBody(req));
      return json(res, 200, { ok: true, ...await enqueueWrite(store, value[store.key], value.expectedRevision) });
    }
  } else if ((req.method === "GET" || req.method === "HEAD") && !relative.startsWith("/") &&
      !/[\u0000\\:]/.test(relative) && !relative.split("/").some((part) => /[. ]$/.test(part))) {
    if (await serveStatic(res, route === internalRoute ? internalDist : clientDist, relative, req.method)) return;
  }
  json(res, 404, { error: "Not Found" });
}

const server = createServer((req, res) => {
  handle(req, res).catch((error) => {
    const status = error?.statusCode ?? 500;
    if (status === 500) console.error("请求处理失败", error?.code ?? error?.name);
    if (status === 413) res.setHeader("Connection", "close");
    req.resume();
    json(res, status, { error: status === 500 ? "服务器处理请求失败" : error.message });
  });
});
server.listen(Number(process.env.PORT ?? "48310"), process.env.HOST ?? "127.0.0.1", () => {
  console.log("Scope Studio port " + server.address().port);
});
