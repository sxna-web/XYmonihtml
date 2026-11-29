# 第707批｜Worker49 Miniflare smoke test 准入门槛与 compatibility_date 证据审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-707
- main 起始 HEAD：`d842ef260844d4e944d9e7aa6a4c068b66b0a3ee`
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker 候选 HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- 本批性质：只读仓库核验、官方配置语义复核、执行环境准入评估；未实施 Harness。

## 1. 本批结论

**状态：`COMPATIBILITY_DATE_UNVERIFIED / OS_NETWORK_ISOLATION_UNAVAILABLE / MINIFLARE_SMOKE_NOT_RUN`。**

1. GitHub 当前 main HEAD 与第706批归档 HEAD 一致，仍为 `d842ef260844d4e944d9e7aa6a4c068b66b0a3ee`。
2. Worker 候选分支当前 HEAD 仍为 `69e6d87861c065d03075be92b98b7bd32f7e8679`，与第706批一致。
3. main 与候选分支完整 Git tree 均未发现 Wrangler 配置（wrangler.toml/json/jsonc）、Cloudflare Worker 部署 workflow 或明确的 Worker compatibility_date 配置。对仓库代码搜索 `compatibility_date` 未取得命中。
4. 当前连接能力未提供可安全使用的 Cloudflare 部署版本只读元数据入口；本批没有连接 Cloudflare、没有读取 Secrets/bindings，也没有用任何凭据尝试查询。故无法证明当前线上 Worker 的 compatibility_date。
5. 当前执行环境为 Linux x86_64、Node v22.16.0、npm 10.9.9；未发现 Docker、Podman、bubblewrap；`unshare -n true` 失败，无法创建独立网络命名空间。Miniflare 官方明确不是强化安全沙箱，因此当前环境不满足 OS 级出站网络隔离准入条件。
6. 依赖尚未安装，workerd 二进制也未在本环境验证。根据上述门槛，本批不安装、不启动、不运行 Miniflare，不写完整 Harness 代码，不制造无效提交。

## 2. 本批重新读取的仓库基线

- 根目录 `AGENTS.md`：blob `1bbd7c32f0cb4f01ce5d4732efd1ed3caede0a0b`。
- `README.md`：blob `c5db2848197225c4356dcb26877821dc77b720d0`。
- 最新 AI 接手卡 `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`：blob `ea7b988aeeb3c0262a764dc13ea88b215a949ab4`。
- 功能基线 `docs/星跃管理平台V2.5_功能基线与权限验收规范.md`：blob `dc8f6fcc0f3e2f8ac18ccdb638e34ace1fd1386e`。
- 开发进度 `docs/星跃管理平台V2.5_开发进度与测试验收记录.md`：blob `e7230dc97bd4134700553fb4f77f6afd4b9084c4`。
- 工具可靠性总方案 `docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md`：blob `b990752ff3080c96eaf64fd5ffdd08f1fd824889`。
- 第706批报告：`docs/audits/StarJump_Worker49_Miniflare稳定版API模块图与网络隔离规格核验_第706批_2026-11-30.md`，blob `2d6c96e46237e4d172e15a1daf970872ffccf01b`。
- 第706批会话：`docs/handoffs/sessions/2026-11-30-706-worker49-miniflare-api-module-network-review.md`，blob `ca1ab2172ad37b565a60487eee836384427cb821`。
- Batch77 准入契约：`backend/worker/V2.5-DEV-B1-APP-IDENTITY-77/D1-HARNESS-ADMISSION-CONTRACT.md`，blob `d4007650b0b47d5409118f94b7e94bdcee21bbf1`；README blob `0a49c7fd8b2c3f8133ec83a500cd228754fc1dee`。

Batch77 要求远端 D1 default-deny、精确数据库身份独立证明、独立读/写/清理授权、合成 run namespace、精确清理账本。它不授权连接 Cloudflare，也不允许以 staging 名称推定隔离性。本批继续遵守。

## 3. compatibility_date 证据结论

### 3.1 仓库检查

- 读取 main 与 Worker 候选分支的递归 Git tree（均未截断）。
- main tree：507 entries；候选 tree：478 entries。
- 两个 tree 均未发现 Wrangler 配置文件或 Worker deploy workflow；现有 `worker-auth49-tests.yml` 等为测试 workflow，不能证明线上部署元数据。
- GitHub 仓库搜索 `compatibility_date` 无结果。
- 仅凭当前日期、Miniflare 默认值、Node 版本、历史部署文档或旧 staging 快照均不能推断线上 Worker compatibility_date。

### 3.2 官方语义复核

Cloudflare 官方说明 compatibility_date 可由 Wrangler 配置、Dashboard 或 Workers Script/Versions API metadata 设置；Dashboard 创建 Worker 会自动设置日期，而通过 API 上传且未提供日期时会回退到最早兼容日期。Wrangler 配置文档将 compatibility_date 列为部署必需配置之一。

官方资料：
- https://developers.cloudflare.com/workers/configuration/compatibility-dates/
- https://developers.cloudflare.com/workers/wrangler/configuration/
- https://developers.cloudflare.com/workers/versions-and-deployments/
- https://developers.cloudflare.com/api/resources/workers/

因此当前结论只能是**线上日期未知**，不得在 Harness 中写入一个猜测日期并宣称与生产一致。

## 4. 最小 Miniflare smoke test 设计（未执行）

前置准入条件：
1. 取得可信、只读的当前部署 Worker Version/Deployment 元数据，记录 compatibility_date 与 compatibility_flags；不得读取或输出 Secret。
2. 若仍无法取得，测试配置必须明确标为独立测试日期/独立测试配置，并在报告中声明与生产配置不一致或未知；不得冒充生产等价验证。
3. 提供 OS 级无外网容器/VM。依赖在隔离前按 lockfile 预取并校验；运行时禁用外网。Miniflare fetchMock 不能替代主机网络隔离。
4. 不提供 Cloudflare 账号、远端 binding、Wrangler remote binding、D1 凭据或环境变量自动发现能力。

拟定 smoke test 顺序：
1. 精确固定 `miniflare@4.20260730.0`，提交 lockfile；不使用 latest 或 beta。
2. 显式 modules 数组列出第706批核实的9个 Worker49 模块，全部显式声明 ESModule，第一项为 `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`；rootPath 指向仓库根目录。
3. 每个测试用例独立 Miniflare 实例；仅提供本地合成 `DB` binding ID；设置 `d1Persist: false`、`cf: false`，不设置 upstream/remote service。
4. 创建 `createFetchMock()` 后立即 `disableNetConnect()`；再以 OS 级隔离作为第二道边界。
5. 通过 `getD1Database("DB")` 执行最小临时表 create/insert/select，确认 D1 binding 可读写；不接真实数据库。
6. 用 `dispatchFetch()` 调用 Worker HTTP 入口，确认九模块加载和路由可达；另设未匹配外部 fetch 请求，预期被拦截并失败。
7. 检查 `cf: false` 配置下请求未触发 Cloudflare CF 元数据外部获取；此项必须按固定 Miniflare 版本实际 API/行为验证，不能仅以配置存在推断通过。
8. 创建第二个全新 Miniflare 实例，确认前一实例的内存 D1 数据不持久化；所有路径在 `finally` 中 `await mf.dispose()`。
9. smoke 全部通过后，再加载完整候选 `APP-GROUP-SYNC-002.sql` 与测试专用 hash guard fixture；之后才运行 ACK 矩阵。SQLite 兼容测试保留，不替代 Miniflare D1 模拟。

推荐文件布局仍为：
- `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/local-runtime-harness/package.json`
- `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/local-runtime-harness/package-lock.json`
- `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/local-runtime-harness/worker-handler.miniflare.integration.test.mjs`
- 同目录 README。

本批不创建上述文件，因为当前 OS 级隔离不满足；提前写入可执行 Harness 会制造无法安全运行的入口。

## 5. 当前执行环境实测

只执行环境能力盘点命令：
- `uname -srm` → Linux 6.18.57 x86_64
- `node -v` → v22.16.0
- `npm -v` → 10.9.9
- `command -v docker` → unavailable
- `command -v podman` → unavailable
- `command -v bwrap` → unavailable
- `unshare -n true` → failed（无创建独立 network namespace 的权限）

因此没有可验证的 OS 级出站网络阻断。未安装 Miniflare/workerd；未执行 smoke test；未执行候选 migration；未执行 ACK runtime 测试。

## 6. 风险、影响与回滚

- Worker.js、APP、候选 DDL/API、现有 SQLite 测试、workflow、Secrets/bindings 均未修改。
- 无 D1 schema/data 影响；无 Cloudflare 网络访问；无 SQL 执行；无 Staging/生产访问；无部署/merge。
- 未实施 H3 异 hash 409 或 H2 同代 hash guard；APP DEV-A2 跨进程重启 hash 稳定性证据仍不足。
- 本批只新增审计/会话文档并更新进度/接手卡；若需撤回，只需回滚本批文档提交，不涉及业务代码或数据库。
- 第703批 CI PENDING_EVIDENCE 状态未因本批改变；第704批已有的特定 Actions 成功证据不能外推为 Miniflare/workerd 测试成功。

## 7. 第708批唯一优先任务

先取得可审计的隔离运行条件与线上 compatibility_date 只读证据：
1. 在不读取 Secrets、不修改部署的前提下，获取当前 Worker active deployment/version 的只读元数据；记录日期与 flags。若当前工具无法提供，继续保持 UNVERIFIED，不向用户索取不必要的源码重复上传。
2. 准备具备 OS 级禁网能力的独立 Linux VM/container，并确认运行时无出站网络；依赖预取与执行环境分离。
3. 只有前两项满足后，才新增 Miniflare smoke test Harness；不加入当前离线 CI，不接真实 D1。
4. 继续不实施异 hash 409/H2 guard，除非 APP 双端稳定性证据已补齐并另行完成设计审查。

## 8. 本批官方来源

- Cloudflare Compatibility dates：说明 compatibility_date 来源与缺省行为。
- Cloudflare Wrangler configuration：配置文件字段与部署配置语义。
- Cloudflare Versions & deployments：版本记录包含 compatibility settings。
- Cloudflare Workers API：版本元数据包含 script_runtime.compatibility_date / compatibility_flags。
