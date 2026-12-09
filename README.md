# Scope Studio · 需求范围规划与内部复用评估工作台

基于 **React 19 + TypeScript + Vite 6 + Ant Design 6 + simple-mind-map + Tailwind CSS v4 + ExcelJS** 构建的双端隔离需求工作台，支持「思维导图」与「需求清单表」双视图协同编修、多端物理隔离部署与带动态公式的 Excel 导出。

## 核心特性

- **双视图协同编辑**：提供「思维导图」与「需求清单表」双向同步视图。导图支持节点就地改字、就近选期浮卡与键盘快速设期；清单表支持阶段统计卡、多维组合筛选、批量设期及弹窗建项；详情抽屉（`DetailDrawer`）统一编辑项目信息、模块描述、需求说明、验收标准与客户备注。
- **双端物理隔离（`dist-client/` vs `dist-internal/`）**：`vite.config.ts` 按构建模式将入口分别输出至独立目录——`client` 模式仅打包公开业务范围（`dist-client/index.html`），构建期彻底排除 `reuse-overlay.json`、`InternalPlugin.tsx`、`internalRemote.ts` 与 `internalXlsxPlugin.ts`；`internal` 模式打包完整内部评估能力（`dist-internal/index.html`）。
- **40 步历史栈撤销 / 重做**：`useScopeStore` 内置最多 `40` 步快照历史栈，覆盖导图编修、表格批量设期、JSON 导入合并及内部评估字段调整。
- **双运行模式无缝切换**：
  - **纯静态模式**：直接部署静态产物或本地开发预览时，若 `./api/doc` 返回 `404` 或非 JSON 响应，自动启用浏览器 `localStorage` 草稿持久化（客户端使用 `scope_studio_client_v5`，内部端使用 `scope_studio_internal_v5`，同一浏览器并行打开双端互不覆盖）。
  - **内置零依赖 Node 协同服务端模式**：通过 `server/index.mjs` 同时托管双端静态资源与 JSON 文件存储接口，实现客户端与内部端共享业务范围文档、内部端独立读写内部评估数据，并提供乐观锁并发控制与历史快照留痕。

## 快速开始

请在仓库根目录（`scope-studio/`）执行以下命令：

### 1. 本地开发预览

```bash
# 首次安装依赖
npm install

# 启动 Vite 开发服务器（默认 http://127.0.0.1:48290）
npm run dev
```

开发模式下可同时访问 `http://127.0.0.1:48290/client.html`（客户端）与 `http://127.0.0.1:48290/internal.html`（内部端）。

### 2. 类型检查、构建与校验

```bash
# 严格 TypeScript 类型检查
npm run typecheck

# 构建双端独立静态产物（产出 dist-client/ 与 dist-internal/）
npm run build

# 产物隔离扫描与 Excel 工作簿结构/公式校验
npm run verify
# 仅校验 Excel 工作簿生成器（跳过构建产物扫描）
npm run verify -- --xlsx-only

# 内置服务端路由隔离、并发锁与重启持久化集成校验
npm run verify:server
```

单独构建某一端可使用 `npm run build:client` 或 `npm run build:internal`。

### 3. 内置协同服务端启动

启动前须先执行 `npm run build` 生成静态产物，并显式指定客户端与内部端访问 slug：

```bash
CLIENT_SLUG=client-demo INTERNAL_SLUG=internal-demo npm start
```

`npm start` 等价于执行 `node server/index.mjs`。支持以下环境变量：

| 环境变量 | 必填 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `CLIENT_SLUG` | 是 | — | 客户端路由标识，仅允许字母、数字、`_`、`-`，映射至 `/r/<CLIENT_SLUG>/` |
| `INTERNAL_SLUG` | 是 | — | 内部端路由标识，仅允许字母、数字、`_`、`-`，且须与 `CLIENT_SLUG` 不同，映射至 `/r/<INTERNAL_SLUG>/` |
| `HOST` | 否 | `127.0.0.1` | 服务端监听地址 |
| `PORT` | 否 | `48310` | 服务端监听端口 |
| `DATA_DIR` | 否 | `./data` | 持久化数据目录（存储 `doc.json`、`internal-meta.json` 及 `history/` 历史快照） |
| `CLIENT_DIST_DIR` | 否 | `../dist-client` | 客户端静态产物目录（相对 `server/index.mjs` 解析，支持绝对路径） |
| `INTERNAL_DIST_DIR` | 否 | `../dist-internal` | 内部端静态产物目录（相对 `server/index.mjs` 解析，支持绝对路径） |
| `SEED_DOC_PATH` | 否 | `../src/data/requirements.json` | 首次启动缺失 `doc.json` 时使用的业务范围种子文件路径 |
| `SEED_OVERLAY_PATH` | 否 | `../src/data/reuse-overlay.json` | 首次启动缺失 `internal-meta.json` 时使用的内部评估种子文件路径 |

服务端路由与隔离策略：

- `GET /healthz`：健康检查，返回 `200` `{"ok": true}`。
- `/r/<CLIENT_SLUG>/`：托管 `CLIENT_DIST_DIR` 静态资源，仅开放 `api/doc`（访问 `api/internal` 返回 `404`）。
- `/r/<INTERNAL_SLUG>/`：托管 `INTERNAL_DIST_DIR` 静态资源，同时开放 `api/doc` 与 `api/internal`。
- 无末尾斜杠的 `/r/<SLUG>` 自动 `302` 重定向至 `/r/<SLUG>/`；所有 `/r/` 响应附带 `Referrer-Policy: no-referrer`、`X-Content-Type-Options: nosniff`、`X-Robots-Tag: noindex, nofollow`；路径穿越与根路径 `/` 统一返回 `404`。

## 导入 / 导出格式规范

### 1. 范围 JSON（`.json` · 支持页面导入 & 导出，亦作 `src/data/requirements.json` 种子格式）

- **导出文件名**：`<project.title>-范围确认.json`（Windows/Unix 非法文件名字符自动替换为 `_`，标题为空时回退为 `项目`）。
- **字段规范**：

| 层级 | 字段名 | 类型 / 合法值 | 必填性 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| 顶层 | `schemaVersion` | `string`（当前 `"1.0"`） | 种子/服务端必填；前端导入可选 | 前端导入时若提供须与当前文档 `"1.0"` 一致 |
| 顶层 | `project` | `object` | 必填 | 包含 5 个必填 `string`：`title`、`subtitle`、`version`、`clientName`、`updatedAt` |
| 顶层 | `tiers` | `RequirementTier[]` | 种子/服务端初始化必填；前端导入忽略 | 固定 3 档（`id` 为 `"p0" \| "p1" \| "p2"`），每项含 `id`、`code`、`name`、`stage`、`desc` |
| 顶层 | `modules` | `RequirementModule[]` | 必填 | 模块列表（可为空数组 `[]`） |
| `module` | `id` | `string` | 必填 | 非空空白且全局唯一，不可与 `"root"`、`"p0"`、`"p1"`、`"p2"` 冲突 |
| `module` | `tierId` | `"p0" \| "p1" \| "p2"` | 必填 | 所属优先级层级 |
| `module` | `code` | `string` | 必填 | 模块编号（如 `"M01"`） |
| `module` | `title` | `string` | 必填 | 模块名称 |
| `module` | `desc` | `string` | 必填 | 模块说明（可为空字符串 `""`） |
| `module` | `items` | `RequirementItem[]` | 必填 | 需求条目列表（可为空数组 `[]`） |
| `item` | `id` | `string` | 必填 | 非空空白且全局唯一，不可与 `"root"`、`"p0"`、`"p1"`、`"p2"` 冲突 |
| `item` | `code` | `string` | 必填 | 需求编号（如 `"REQ-001"`） |
| `item` | `title` | `string` | 必填 | 功能名称 |
| `item` | `included` | `boolean` | 必填 | 是否纳入范围 |
| `item` | `phase` | `"phase1" \| "phase2" \| "phase3" \| "none"` | 导入可选；建议显式提供 | 规划期数 |
| `item` | `desc` | `string` | 必填 | 业务功能说明（可为空字符串 `""`） |
| `item` | `acceptance` | `string` | 必填 | 验收标准（可为空字符串 `""`） |
| `item` | `clientNote` | `string` | 必填 | 客户备注（可为空字符串 `""`） |

- **校验与兼容规则**：
  - `schemaVersion` 当前为 `"1.0"`（前端导入可省略，若填写须与当前文档一致；服务端与种子文件启动加载必须提供）。
  - 所有 `module.id` 与 `item.id` 须含非空白字符且全局唯一，不可与 `"root"`、`"p0"`、`"p1"`、`"p2"` 冲突。
  - `included` 为必填布尔值；`phase` 取值为 `"phase1" | "phase2" | "phase3" | "none"`。前端或服务端导入时若省略 `phase`，按 `included` 与所属模块 `tierId` 自动推断（`true` 时 `p0→phase1`、`p1→phase2`、`p2→phase3`；`false` 时为 `"none"`）；若显式提供 `phase`，则将 `included` 自动规范化为 `phase !== "none"`。
  - 在内部端导入范围 JSON 时，按 `item.id` 自动保留已有内部评估，新增条目自动标记为「待评估」（`待补充评估`）；服务端入库时会自动剥离未知字段。

- **可直接导入测试的最小合法 JSON 示例**（通过页面右上角「导入范围 JSON」直接导入；若用作 `requirements.json` 种子文件，需补充完整的 3 档 `tiers` 数组）：

```json
{
  "schemaVersion": "1.0",
  "project": {
    "title": "最小导入示例项目",
    "subtitle": "用于验证范围 JSON 导入流程",
    "version": "v1.0.0",
    "clientName": "测试客户",
    "updatedAt": "2026-12-09"
  },
  "modules": [
    {
      "id": "mod-demo-01",
      "tierId": "p0",
      "code": "M01",
      "title": "基础功能模块",
      "desc": "最小示例模块说明",
      "items": [
        {
          "id": "req-demo-01",
          "code": "REQ-001",
          "title": "示例核心功能",
          "phase": "phase1",
          "included": true,
          "desc": "最小示例功能说明。",
          "acceptance": "能够成功导入并在导图与清单表中展示。",
          "clientNote": ""
        }
      ]
    }
  ]
}
```

### 2. 内部评估 JSON（`src/data/reuse-overlay.json` · 内部端配置与服务端种子格式）

- **隔离原则**：内部评估数据仅在 `internal` 构建模式下由 `src/internal/internalXlsxPlugin.ts` 引入，严禁打包进 `dist-client/`（`npm run verify` 会扫描拦截公开端产物）。当前页面端仅提供内置种子配置加载、抽屉就地编辑（写入本地草稿或同步至内部端 `/api/internal`），不通过前端「导入范围 JSON」入口覆盖。
- **字段说明**：
  - `sources`：固定 3 档底座来源枚举字典，分别对应 `reuse`（`直接复用` / `复用`）、`adapt`（`改造底座` / `改造`）、`new`（`净新增` / `新增`）。
  - `items`：以 `item.id` 为键的评估映射对象，每项包含 4 个必填字段（服务端接口 `/api/internal` 要求 `items` 非空）：
    - `source`：`"reuse" | "adapt" | "new"`
    - `baseRef` (`string`)：参考底座模块或路径（纯新增可填 `"无（纯业务新增）"` 或 `""`）
    - `effortDays` (`number`)：预估净人天，须为有限非负数字（`>= 0`，页面输入精度保留 2 位小数）
    - `vendorNote` (`string`)：乙方交付备注（记录改造点、前置依赖或风险说明，可为空字符串 `""`）

- **最小合法 JSON 示例**：

```json
{
  "sources": {
    "reuse": { "id": "reuse", "label": "直接复用", "short": "复用" },
    "adapt": { "id": "adapt", "label": "改造底座", "short": "改造" },
    "new": { "id": "new", "label": "净新增", "short": "新增" }
  },
  "items": {
    "req-demo-01": {
      "source": "adapt",
      "baseRef": "packages/core/src/example.ts",
      "effortDays": 2.5,
      "vendorNote": "复用核心框架，按本期需求调整校验规则。"
    }
  }
}
```

### 3. Excel 工作簿导出（`.xlsx` · 仅导出）

导出菜单支持以下 **6 种期数范围选项**（对应 `src/lib/phases.ts`）：

| 范围选项 | 菜单文案 | 文件名范围后缀 | 说明 |
| :--- | :--- | :--- | :--- |
| `all` | 全部需求（含暂不做） | （无后缀，文件名以 `-` 连接） | 导出全部条目的全量清单 |
| `active` | 已排期需求（一/二/三期） | `-已排期` | 仅导出 `phase !== "none"` 条目 |
| `phase1` | 仅一期需求 | `-一期` | 仅导出 `phase === "phase1"` 条目 |
| `phase1_2` | 一期 + 二期需求 | `-一二期` | 导出 `phase1` 与 `phase2` 条目 |
| `phase2` | 仅二期需求 | `-二期` | 仅导出 `phase === "phase2"` 条目 |
| `phase3` | 仅三期需求 | `-三期` | 仅导出 `phase === "phase3"` 条目 |

- **甲方版（`<项目名><范围后缀>需求清单.xlsx`）**：选 `all` 时生成 `<项目名>-需求清单.xlsx`，其余范围如 `<项目名>-一期需求清单.xlsx`。
  - **Sheet 1 `需求清单明细`**（10 列，首行冻结 + 自动筛选）：`序号`、`需求编号`、`优先级`、`规划期数`、`所属模块`、`功能名称`、`纳入范围`、`业务功能说明`、`验收标准`、`客户备注`。
  - **Sheet 2 `范围统计汇总`**：包含「项目信息」、「按规划期数」与「按优先级」两组统计明细（使用 `COUNTIF` / `COUNTIFS` / `SUM` 动态公式与差值公式核算清单条数、纳入条数与未纳入条数），以及「签字确认」栏。
- **乙方内部版（`<项目名><范围后缀>内部复用评估.xlsx`）**：选 `all` 时生成 `<项目名>-内部复用评估.xlsx`，其余范围如 `<项目名>-一期内部复用评估.xlsx`。
  - **Sheet 1 `内部需求与复用评估`**（14 列，首行冻结 + 自动筛选）：前 10 列同甲方版，追加 `底座来源`、`参考底座模块`、`预估净人天`、`乙方交付备注`（未评估条目来源显示「待评估」，人天留空）。
  - **Sheet 2 `工期与复用核算`**：包含项目名称与「评估完整度」提示（统计已排期未评估需求数，未评估暂按 0 人天计），以及「按规划期数」「按优先级」「按底座来源」三组统计表（使用 `COUNTIF` / `COUNTIFS` / `SUMIF` / `SUMIFS` / `SUM` 动态公式核算清单条数、纳入条数、预估净人天与纳入净人天）。

### 4. 思维导图导出（`.png` / `.xmind` · 仅导出）

在思维导图画布工具栏「导出」下拉菜单（或移动端更多菜单）中触发：
- **导出高清 PNG**：`<项目名>.png`
- **导出 XMind 原文件**：`<项目名>.xmind`（项目名清洗后为空时回退为 `需求范围导图`）

### 5. 内置协同服务端 API 速查

| 接口 | 适用路由 | 说明 |
| :--- | :--- | :--- |
| `GET /healthz` | 全局 | 健康检查，返回 `{"ok": true}` |
| `GET /r/<SLUG>/api/doc` | 客户端 / 内部端 | 获取共享业务范围文档 `{ doc, updatedAt, revision }` |
| `PUT /r/<SLUG>/api/doc` | 客户端 / 内部端 | 保存共享业务范围文档，请求体 `{ doc, expectedRevision }` |
| `GET /r/<INTERNAL_SLUG>/api/internal` | 仅内部端 | 获取内部评估映射 `{ internalMap, updatedAt, revision }`（客户端访问返回 `404`） |
| `PUT /r/<INTERNAL_SLUG>/api/internal` | 仅内部端 | 保存内部评估映射，请求体 `{ internalMap, expectedRevision }`（客户端访问返回 `404`） |

**并发锁、限制与历史快照**：
- 所有 `PUT` 请求**必须**在请求体中提供正整数 `expectedRevision` 乐观锁；缺失或非正整数返回 `400`，与服务端当前版本不一致时返回 `409`。
- 单个请求体上限为 **2 MB**（超限返回 `413`），无效 JSON 或字段校验失败返回 `400`。
- 每次成功更新串行排队并通过临时文件 `.tmp-<uuid>` 原子写入磁盘，同时在 `data/history/` 下按 `doc-<timestamp>.json` 与 `internal-<timestamp>.json` 各自自动保留最近 **30 份**历史快照。

## 快捷键与交互说明

| 作用域 | 按键 / 操作 | 功能说明 |
| :--- | :--- | :--- |
| 全局 | `Ctrl/Cmd + S` | 保存当前方案（协同模式保存至服务器，纯静态模式保存至本地草稿） |
| 全局 | `Ctrl/Cmd + Z` | 撤销上一步变更（最多 40 步；输入框及导图文字编辑框内自动避让） |
| 全局 | `Ctrl/Cmd + Shift + Z` / `Ctrl/Cmd + Y` | 重做变更（输入框及导图文字编辑框内自动避让） |
| 思维导图 | `1` / `2` / `3` / `0` | 选中非根节点时，快速将该节点或整组下级设为「一期 / 二期 / 三期 / 暂不做」 |
| 思维导图 | `Tab` / `Enter` | 选中节点下插入子节点（`Tab`）或非根节点插入同级节点（`Enter`） |
| 思维导图 | `Esc` | 取消节点文字编辑框或关闭右键菜单 |
| 思维导图 | 单击 / 双击 / 右键 / 滚轮 | 单击弹出就近选期浮卡；双击就地改字；右键更多操作；滚轮缩放画布 |

## 项目目录结构

```text
scope-studio/
├── .gitignore                      # Git 忽略规则（构建产物、本地运行数据与环境变量）
├── client.html                     # 甲方公开审阅端入口 HTML
├── internal.html                   # 乙方内部评估端入口 HTML
├── package.json                    # 脚本命令与依赖定义
├── tsconfig.json                   # TypeScript 配置
├── vite.config.ts                  # 双模式物理隔离构建配置（dist-client / dist-internal）
├── server/
│   └── index.mjs                   # 零依赖 Node 协同服务端（路由隔离、乐观锁、历史快照）
├── scripts/
│   ├── verify-builds.mjs           # 构建产物隔离扫描与 Excel 工作簿结构/公式校验脚本
│   └── verify-server.mjs           # 服务端路由隔离、并发锁、校验与重启恢复集成校验脚本
└── src/
    ├── entries/
    │   ├── client.tsx              # 客户端入口（严禁引入内部评估数据与插件）
    │   └── internal.tsx            # 内部端入口（挂载 reuse-overlay.json 与 InternalPlugin）
    ├── components/
    │   ├── ScopeStudioApp.tsx      # 主壳层（顶栏、双视图切换、导入导出、撤销重做与远程同步）
    │   ├── SimpleMindMapView.tsx   # 思维导图视图（画布交互、选期浮卡、PNG/XMind 导出）
    │   ├── RequirementTableView.tsx# 需求清单表视图（统计卡、多维筛选、批量设期与建项弹窗）
    │   └── DetailDrawer.tsx        # 详情抽屉（项目/层级/模块/需求编辑与内部插槽挂载）
    ├── internal/
    │   ├── InternalPlugin.tsx      # 内部评估插件（复用率/净人天统计、节点标签与抽屉表单）
    │   ├── internalRemote.ts       # 内部评估远程读写客户端（/api/internal）
    │   └── internalXlsxPlugin.ts   # 内部 14 列评估工作簿导出引擎
    ├── lib/
    │   ├── mindmapBridge.ts        # 文档模型与 simple-mind-map 树双向映射
    │   ├── phases.ts               # 四档规划期数与 6 种导出范围定义
    │   ├── remoteStorage.ts        # 远程文档读写客户端与响应校验（/api/doc）
    │   ├── store.ts                # 状态管理、40 步历史栈、localStorage 草稿与 JSON 安全合并
    │   └── xlsx.ts                 # 甲方 10 列需求清单工作簿导出引擎
    ├── data/
    │   ├── requirements.json       # 共享基准需求清单种子数据
    │   └── reuse-overlay.json      # 内部复用来源、参考底座与净人天种子数据（仅 internal 打包）
    ├── styles/
    │   ├── theme.ts                # Ant Design 6 Warm Atelier 暖纸主题令牌配置
    │   └── globals.css             # Tailwind CSS v4 基础样式与导图编辑框样式
    └── types/
        ├── scope.ts                # 跨模块共享类型契约
        └── simple-mind-map.d.ts    # simple-mind-map 类型声明
```
