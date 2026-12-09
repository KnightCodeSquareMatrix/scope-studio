import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, rmdir } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const tempRoot = await mkdtemp(path.join(tmpdir(), "scope-studio-"));
const dataDir = path.resolve(tempRoot, "data");
const host = "127.0.0.1";
const env = { ...process.env, HOST: host, PORT: "0", DATA_DIR: dataDir,
  CLIENT_SLUG: "client-" + randomUUID(), INTERNAL_SLUG: "internal-" + randomUUID() };
for (const key of ["CLIENT_DIST_DIR", "INTERNAL_DIST_DIR", "SEED_DOC_PATH", "SEED_OVERLAY_PATH"]) delete env[key];
const client = "/r/" + env.CLIENT_SLUG;
const internal = "/r/" + env.INTERNAL_SLUG;
const sensitive = /reuse-overlay|packages\/auth-core|packages\/rbac|直接复用|改造底座|净人天|vendorNote|effortDays|baseRef/i;
const jsonFile = async (...parts) => JSON.parse(await readFile(path.join(dataDir, ...parts), "utf8"));

let running;
let port;
async function start() {
  const child = spawn(process.execPath, ["server/index.mjs"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  running = { child, closed: new Promise((resolve) => child.once("close", resolve)) };
  port = await new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => reject(new Error("服务端启动超时")), 10_000);
    child.stderr.setEncoding("utf8").on("data", (data) => { stderr += data; });
    child.stdout.setEncoding("utf8").on("data", (data) => {
      stdout += data;
      const match = /^Scope Studio port (\d+)\r?$/m.exec(stdout);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      reject(new Error("服务端在就绪前退出（" + code + "）\n" + stderr));
    });
  });
}

async function stop() {
  if (!running) return;
  running.child.kill();
  await running.closed;
  running = undefined;
}

function fetchRoute(route, options) {
  return fetch("http://" + host + ":" + port + route,
    { redirect: "manual", signal: AbortSignal.timeout(5000), ...options });
}

async function send(route, expected, options) {
  const response = await fetchRoute(route, options);
  assert.equal(response.status, expected, (options?.method ?? "GET") + " " + route);
  return response;
}

function putRequest(route, value) {
  return fetchRoute(route, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  });
}

async function put(route, value, expected = 200) {
  const response = await putRequest(route, value);
  assert.equal(response.status, expected, "PUT " + route);
  return response.json();
}

function rawRequest(route, options) {
  return new Promise((resolve, reject) => {
    const req = request({ host, port, path: route, signal: AbortSignal.timeout(5000), ...options }, (res) => {
      res.setEncoding("utf8");
      let body = "";
      res.on("data", (chunk) => { body += chunk; });
      res.once("error", reject);
      res.once("end", () => {
        resolve({ status: res.statusCode, headers: res.headers, body });
        req.destroy();
      });
    });
    req.once("error", reject);
    if (options?.method === "PUT") req.write(Buffer.alloc(2 * 1024 * 1024 + 1));
    else req.end();
  });
}

function assertProtected(headers) {
  assert.equal(headers.get("referrer-policy"), "no-referrer");
  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.equal(headers.get("x-robots-tag"), "noindex, nofollow");
}

try {
  await start();
  assert.deepEqual(await (await send("/healthz", 200)).json(), { ok: true });
  await send("/", 404);
  for (const route of [client, internal]) {
    const redirect = await send(route, 302);
    assert.equal(redirect.headers.get("location"), route + "/");
    assertProtected(redirect.headers);
    const html = await send(route + "/", 200);
    assert.match(html.headers.get("content-type"), /text\/html/);
    assert.equal(html.headers.get("cache-control"), "no-store");
    assertProtected(html.headers);
    const markup = await html.text();
    if (route === client) assert.doesNotMatch(markup, sensitive);
    const asset = /\bsrc="\.\/(assets\/[^"]+\.js)"/.exec(markup);
    assert.ok(asset, "构建页面缺少入口脚本");
    const script = await send(route + "/" + asset[1], 200);
    assert.match(script.headers.get("content-type"), /javascript/);
    assert.match(script.headers.get("cache-control"), /immutable/);
    if (route === client) assert.doesNotMatch(await script.text(), sensitive);
    else await script.body.cancel();
  }
  for (const invalid of ["/api/internal", "/api/unmatched", "/api/doc/"]) {
    const missing = await send(client + invalid, 404);
    assert.equal(missing.headers.get("cache-control"), "no-store");
    assertProtected(missing.headers);
  }
  await put(client + "/api/internal", {}, 404);
  for (const relative of ["../dist-internal/index.html", "%2e%2e/dist-internal/index.html"]) {
    assert.equal((await rawRequest(client + "/" + relative)).status, 404);
  }
  console.log("[routes] health 200, both redirects 302, HTML and JS isolated, traversal/root/API misses 404");

  const clientDoc = client + "/api/doc";
  const internalDoc = internal + "/api/doc";
  const metaRoute = internal + "/api/internal";
  const response = await send(clientDoc, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assertProtected(response.headers);
  const seed = await response.json();
  const seedItems = seed.doc.modules.flatMap(({ items }) => items);
  assert.ok(seedItems.length > 0, "需求种子不能为空");
  const seedMeta = await (await send(metaRoute, 200)).json();
  assert.equal(Object.keys(seedMeta.internalMap).length, seedItems.length);
  const { doc } = structuredClone(seed);
  assert.doesNotMatch(JSON.stringify(doc), sensitive);
  const [item, legacy] = doc.modules.flatMap(({ items }) => items);
  assert.ok(legacy, "文档保存和旧格式校验至少需要两条种子需求");
  const legacyPhase = legacy.phase;
  const phase = item.phase === "phase2" ? "phase3" : "phase2";
  const title = "持久化验收 · " + item.title;
  assert.match((await put(clientDoc, { doc }, 400)).error, /expectedRevision/);
  const docUpdate = { doc, expectedRevision: seed.revision };
  Object.assign(item, { title, phase: "bad-phase", included: false, effortDays: 999, vendorNote: "discard me" });
  assert.match((await put(clientDoc, docUpdate, 400)).error, /规划期数/);
  item.phase = phase;
  const legacyId = legacy.id;
  legacy.id = item.id;
  assert.match((await put(clientDoc, docUpdate, 400)).error, /重复/);
  legacy.id = legacyId;
  delete legacy.phase;
  doc.internalMap = { [item.id]: { effortDays: 999 } };
  doc.tiers[0].vendorNote = "discard me";
  const changed = await put(clientDoc, docUpdate);
  assert.equal(changed.ok, true);
  assert.equal(changed.revision, seed.revision + 1);
  const changedItems = changed.doc.modules.flatMap(({ items }) => items);
  const changedItem = changedItems.find(({ id }) => id === item.id);
  const changedLegacy = changedItems.find(({ id }) => id === legacyId);
  assert.ok(changedItem && changedLegacy, "保存后缺少验收需求");
  assert.equal(changedItem.title, title);
  assert.equal(changedItem.phase, phase);
  assert.equal(changedItem.included, true);
  assert.equal(changedLegacy.phase, legacyPhase);
  assert.doesNotMatch(JSON.stringify(changed.doc), sensitive);
  const stale = await put(clientDoc, { ...docUpdate, doc: { ...doc, modules: null } }, 409);
  assert.match(stale.error, /已有更新版本/);
  const { ok: docSaved, ...savedDoc } = changed;
  assert.equal(docSaved, true);
  assert.deepEqual(await (await send(internalDoc, 200)).json(), savedDoc);
  assert.deepEqual(await jsonFile("doc.json"), savedDoc);

  const entry = { source: "adapt", baseRef: "验收引用", effortDays: 2, vendorNote: "仅内部查看" };
  const internalMap = { ...seedMeta.internalMap, [item.id]: { ...entry, extra: "discard me" } };
  assert.match((await put(metaRoute, { internalMap }, 400)).error, /expectedRevision/);
  const expectedRevision = seedMeta.revision;
  assert.match((await put(metaRoute, { internalMap: {}, expectedRevision }, 400)).error, /不能为空/);
  const invalidMap = { [item.id]: { ...entry, effortDays: -1 } };
  assert.match((await put(metaRoute, { internalMap: invalidMap, expectedRevision }, 400)).error, /字段无效/);
  const { ok: metaSaved, ...savedMeta } = await put(metaRoute, { internalMap, expectedRevision });
  assert.equal(metaSaved, true);
  assert.deepEqual(savedMeta.internalMap[item.id], entry);
  assert.equal(savedMeta.revision, seedMeta.revision + 1);
  assert.deepEqual(await jsonFile("internal-meta.json"), savedMeta);
  assert.deepEqual(await jsonFile("doc.json"), savedDoc);
  console.log("[storage] " + seedItems.length + " items, shared doc PUT/GET, phase normalization, unknown fields stripped, separate metadata");

  const malformed = await send(clientDoc, 400, { method: "PUT", body: "{" });
  assert.match((await malformed.json()).error, /JSON/);
  const oversized = await rawRequest(clientDoc, { method: "PUT" });
  assert.equal(oversized.status, 413);
  assert.match(oversized.headers["content-type"], /application\/json/);
  assert.match(JSON.parse(oversized.body).error, /2 MB/);
  assert.deepEqual(await (await send(clientDoc, 200)).json(), savedDoc);

  const concurrentUpdate = { internalMap, expectedRevision: savedMeta.revision };
  const concurrent = await Promise.all([
    putRequest(metaRoute, concurrentUpdate),
    putRequest(metaRoute, concurrentUpdate),
  ]);
  concurrent.sort((left, right) => left.status - right.status);
  assert.deepEqual(concurrent.map(({ status }) => status), [200, 409]);
  const [winner, conflict] = concurrent;
  let latest = await winner.json();
  assert.equal(latest.ok, true);
  assert.equal(latest.revision, savedMeta.revision + 1);
  assert.match((await conflict.json()).error, /已有更新版本/);

  for (let index = 0; index < 31; index += 1) {
    const expectedRevision = latest.revision;
    latest = await put(metaRoute, { internalMap, expectedRevision });
    assert.equal(latest.revision, expectedRevision + 1);
  }
  const { ok: latestSaved, ...latestMeta } = latest;
  assert.equal(latestSaved, true);
  const history = await readdir(path.join(dataDir, "history"));
  const docHistory = history.filter((name) => /^doc-\d+\.json$/.test(name));
  const backupTime = (name) => Number(name.slice("internal-".length, -".json".length));
  const metaHistory = history.filter((name) => /^internal-\d+\.json$/.test(name))
    .sort((left, right) => backupTime(left) - backupTime(right));
  assert.equal(docHistory.length, 1);
  assert.equal(metaHistory.length, 30);
  assert.deepEqual(await jsonFile("history", docHistory[0]), seed);
  const backupRevisions = await Promise.all(metaHistory.map(async (name) => (await jsonFile("history", name)).revision));
  assert.deepEqual(backupRevisions, Array.from({ length: 30 }, (_, index) => latestMeta.revision - 30 + index),
    "内部备份应按保存时间保留连续的最近 30 个版本");
  const dataFiles = await readdir(dataDir);
  assert.ok([...dataFiles, ...history].every((name) => !name.startsWith(".tmp-")), "数据目录存在残留临时文件");
  console.log("[validation] missing revision and bad requests 400, oversized body 413, stale and concurrent writes 409");
  console.log("[history] 31 sequential PUTs, newest 30 internal backups and 1 document backup retained");

  await stop();
  await start();
  assert.deepEqual(await (await send(clientDoc, 200)).json(), savedDoc);
  assert.deepEqual(await (await send(internalDoc, 200)).json(), savedDoc);
  assert.deepEqual(await (await send(metaRoute, 200)).json(), latestMeta);
  console.log("[restart] doc and metadata preserved with their timestamps and revisions");

  for (const overrides of [{ CLIENT_SLUG: "" }, { CLIENT_SLUG: "bad/slug" },
    { INTERNAL_SLUG: ".." }, { INTERNAL_SLUG: env.CLIENT_SLUG }]) {
    const result = spawnSync(process.execPath, ["server/index.mjs"], {
      cwd: root, env: { ...env, ...overrides }, encoding: "utf8", timeout: 5000,
    });
    assert.ifError(result.error);
    assert.ok(result.status > 0, "非法 slug 应以非零退出");
    assert.match(result.stderr, /CLIENT_SLUG|INTERNAL_SLUG/);
  }
  console.log("[startup] missing, invalid and identical slugs rejected");
} finally {
  await stop();
  assert.equal(path.dirname(dataDir), tempRoot);
  await rm(dataDir, { recursive: true, force: true });
  await rmdir(tempRoot);
}
console.log("[verify-server] passed, temporary data removed");
