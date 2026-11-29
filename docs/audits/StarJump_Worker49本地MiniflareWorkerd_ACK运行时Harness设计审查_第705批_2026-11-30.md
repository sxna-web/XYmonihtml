# 第705批｜Worker49 本地 Miniflare/workerd ACK 运行时测试入口设计审查

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-705
- main起始HEAD：5eab1844227a2d7aafa6a7b625a21e2ce5de7117
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab
- Worker候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679
- Worker.js blob：5d766c2d9c4901aa894839a6645096f1bd6de9b8
- workflow blob：6343a0ad0d0d9d1d8fb29e4106de3497b309fd5e
- 当前阶段：设计审查；未新增依赖、配置、测试文件或workflow。

## 1. 本批目标与结论

在第704批Actions 177/177通过后，评估如何增加真正运行在workerd/Miniflare环境中的本地D1 Worker.fetch测试，以补足当前单同步SQLite adapter的运行时差距。

结论：技术路线可行，但应独立于当前离线Node CI。推荐以Miniflare直接启动Worker模块并注入临时D1 binding DB，在workerd环境中通过dispatchFetch请求真实Worker入口；每个测试创建独立临时数据库，先创建ACK路由依赖的最小前置表，再加载完整候选APP-GROUP-SYNC-002.sql，最后执行Worker请求与数据库断言。该路线只提供本地workerd/Miniflare运行时证据，不等于托管Cloudflare D1。

## 2. 本批实际核对

1. Worker候选分支ref仍指向69e6d87861c065d03075be92b98b7bd32f7e8679。
2. Worker49 Worker.js直接导入本地授权适配器及Protocol66 card group handler/service/D1 adapter/owner transfer adapter；模块依赖均为仓库相对路径。
3. Worker环境读取项包括DB、ADMIN_ORIGIN、ADMIN_TOKEN、ALLOW_REGISTRATION、APP_HMAC_SECRET、CONVERT_HOST_ALLOWLIST、CONVERT_HOURLY_LIMIT、CONVERT_KEY、CONVERT_MINUTE_LIMIT、DIAGNOSTICS、IMPERSONATION_TTL_MINUTES、SESSION_PEPPER、SESSION_TTL_HOURS。
4. DB是唯一在本次静态检索中发现的Worker env service binding；没有发现KV、R2、Queue、Durable Object binding使用。
5. Worker的订阅源抓取路径调用全局fetch，且带重定向拒绝、超时与响应体大小限制。该网络出口必须在本地运行时Harness中fail-closed拦截；不能允许测试意外访问真实订阅URL。
6. 默认Worker导出入口提供fetch(req, env)；本任务目标为ACK HTTP路由，不需要执行scheduled/queue事件。
7. 候选workflow仅使用Node 22内置能力，无npm安装步骤；仓库当前没有Worker49专用package.json、wrangler.toml/jsonc、Vitest/Miniflare配置或依赖锁文件。
8. Batch77 D1-HARNESS-ADMISSION-CONTRACT.md要求远端D1 default-deny、精确database ID/binding身份独立核验、独立读/写/清理授权；并明确CI不得持有D1凭据或网络权限。

## 3. 推荐架构（只设计，未实施）

### 3.1 测试运行时

- 独立目录建议：backend/worker/V2.5-DEV-B1-CORE-AUTH-49/local-runtime-harness/。
- 使用Node 22运行独立测试入口；Miniflare启动候选Worker.js模块，调用其Worker fetch入口。
- 通过程序化配置提供D1 binding，名称严格为DB；不读取Wrangler配置，不读取Cloudflare账户、API token、Secrets或本机credential store。
- 使用workerd兼容日期与Miniflare版本固定配置；具体版本必须在实施时依据官方包元数据和API文档核对后精确锁定，不在本设计阶段猜测版本号。
- 不把当前worker-handler.sqlite-compat.integration.test.mjs改成Miniflare测试；保留现有Node SQLite测试作为快速离线模型，新增独立运行时测试文件，避免改变已验证测试语义。

### 3.2 临时D1与schema准备

- 每个测试用例使用新建Miniflare实例/独立内存D1实例；不使用持久化目录，不共享跨测试DB状态。
- D1只通过本次Miniflare实例提供的DB binding访问。
- 按现有SQLite ACK fixture已验证的最小前置表准备app_entitlements、app_free_grants，随后执行完整候选APP-GROUP-SYNC-002.sql。
- 所有fixture ID使用明显的local-mf-前缀；不使用真实用户、设备、管理员、卡密或订阅数据。
- 测试专用hash guard trigger仅作为临时测试fixture在内存D1创建，必须在测试说明中与候选DDL区分，不得写回候选migration。
- 通过真实D1 binding对象调用Worker，不再以自制SQLite DB.batch adapter代替D1 API；测试应直接观察workerd中Worker请求结果、D1读写和batch失败结果。

### 3.3 最小测试矩阵

1. 首次ACK写入并返回成功。
2. 同device/event、同result_hash重放保持幂等。
3. 测试专用trigger产生ACK_RESULT_HASH_CONFLICT时，核实当前Worker错误包装与HTTP响应（当前预期仍为通用500，不预设409）。
4. H3后续语句冲突时，核实同一D1 batch内先前H3 ACK和H2 applied progress均回滚。
5. 同一workerd实例中对同hash请求执行Promise.all，记录实际D1结果；不得将其命名为多实例/跨库并发证明。
6. 对异hash请求执行Promise.all，只记录本地workerd/D1的调度和最终持久化状态；不推断托管D1生产锁行为。

### 3.4 网络与凭据边界

- Harness默认没有任何Cloudflare账号、API token、生产/测试D1 ID或远端binding配置入口。
- Worker环境变量只使用本地合成值；如测试需要SESSION_PEPPER/ADMIN_TOKEN/APP_HMAC_SECRET，使用测试专用固定dummy值，不复用任何真实Secrets。
- 必须使用Miniflare/workerd支持的出站服务拦截机制，将所有非本地请求fail-closed；实施前先按所锁定版本核对outboundService/服务绑定配置API，禁止猜API名称或默认允许外网。
- ACK测试不应访问订阅源抓取路由。任何意外外部fetch都必须立即失败并使测试失败。
- 测试结束销毁Miniflare实例并验证临时存储不落盘；不执行广泛SQL清理，不连接外部数据库。
- npm包安装属于开发环境准备；若需要从npm获取依赖，必须只在受控开发环境执行，记录包版本与完整性。现有GitHub Actions离线工作流不增加npm安装或网络步骤。

## 4. CI与工具可靠性决策

- 当前worker-auth49-tests.yml保持不变：Node 22内置SQLite测试仍作为离线CI门禁。
- Batch77要求CI不具备D1凭据和网络权限；因此本地Miniflare依赖未被预置/缓存且需要从npm下载时，不得直接加入当前CI。
- 本地workerd测试先作为开发者受控环境的可选验证；只有未来能证明依赖来源、缓存完整性、无外网权限且不含Cloudflare凭据，才可另行评估隔离CI job。
- 不创建真实D1 binding，不执行wrangler d1命令，不从环境或配置自动发现数据库身份。

## 5. 风险与待解决问题

1. Miniflare版本与API：实施前必须核验所选精确版本的scriptPath/modules、d1Databases、getD1Database、dispatchFetch和outbound拦截接口。
2. Worker import graph：需确认Miniflare可加载Worker.js所有跨目录ES module依赖，无额外node builtin或动态import缺口。
3. D1迁移兼容：候选SQL在Node SQLite已运行，不等于Miniflare D1兼容；首次执行必须独立报告语法/trigger差异。
4. 错误传播：workerd D1 batch抛错与Worker通用500封装需要通过实际响应和持久化状态共同验证。
5. 外网隔离：若所选Miniflare版本不能可靠阻断所有外部fetch，则不运行测试，先解决网络隔离；不得以“不打算访问”替代技术门禁。
6. 当前用户主要通过手机操作，不能假设用户可在本机安装Node/npm。此方案现阶段只形成可复核设计，不要求用户执行本地命令。

## 6. 数据库/API/Worker/APP/部署影响

- Worker.js、APP、候选DDL/API、测试文件、workflow：均未修改。
- 真实D1：未连接、未执行SQL。
- Miniflare/workerd：仅设计，未安装、未运行。
- Secrets/bindings：未读取、未修改。
- Staging/生产/部署/merge：未执行。

## 7. 下一批建议

第706批在不新增依赖的前提下，进一步核对Miniflare精确版本文档/API与当前Worker import graph，形成可实施的最小文件清单和网络阻断验收点。若当前工具无法获取权威API文档，则保持设计未定，不猜配置、不写代码。实施前再次确认Batch77边界。
