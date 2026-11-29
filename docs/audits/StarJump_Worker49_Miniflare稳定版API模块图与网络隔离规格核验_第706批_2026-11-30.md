# 第706批｜Worker49 Miniflare稳定版API、模块图与网络隔离实施规格核验

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-706
- main起始HEAD：5c4857f157a34cdbb3b2c9398fe50c5ee13ca891
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab
- Worker候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679
- Worker.js blob：5d766c2d9c4901aa894839a6645096f1bd6de9b8
- 候选DDL blob：6fd62f714d28aa867a55d98aa3f44a57b13db23e
- 当前阶段：官方API与模块图核验完成；仍为设计规格，未实施代码。

## 1. 本批结论

第705批未明确的Miniflare API与网络拦截方式现已通过Cloudflare官方文档及npm稳定版包资料核实。建议实施时固定Miniflare稳定版4.20260730.0，不使用当前5.20261123.1-beta。关键原因：v4稳定版有D1、dispatchFetch、fetchMock/createFetchMock和d1Persist配置；v5 beta已移除fetchMock/createFetchMock，并调整持久化选项，不能把两代配置混用。

另发现Worker入口Worker.js虽然扩展名为.js，实际使用ES Module import/export语法。Miniflare默认模块规则将.mjs识别为ESModule、.js/.cjs识别为CommonJS；若只写modules:true而不修正规则，入口可能按错误模块类型加载。推荐通过显式modules数组声明整个静态模块图，第一项必须是Worker.js且类型ESModule，避免依赖默认扩展名猜测。

## 2. 官方资料与版本决策

1. Cloudflare Miniflare Get Started：
https://developers.cloudflare.com/workers/testing/miniflare/get-started/
支持modules、scriptPath、dispatchFetch和dispose。
2. Cloudflare Miniflare D1：
https://developers.cloudflare.com/workers/testing/miniflare/storage/d1/
支持d1Databases配置与getD1Database("DB")。
3. Cloudflare Miniflare Modules：
https://developers.cloudflare.com/workers/testing/miniflare/core/modules/
默认规则为.mjs => ESModule、.js/.cjs => CommonJS；modulesRules可以覆盖默认规则。
4. Cloudflare Miniflare Writing Tests：
https://developers.cloudflare.com/workers/testing/miniflare/writing-tests/
支持显式modules数组，也支持scriptPath + modules:true + modulesRules自动遍历静态依赖；Node测试通过dispatchFetch访问workerd中的Worker。
5. Cloudflare Miniflare Web Standards：
https://developers.cloudflare.com/workers/testing/miniflare/core/standards/
createFetchMock()创建MockAgent；fetchMock.disableNetConnect()使未匹配的Worker fetch请求失败。
6. Cloudflare Miniflare项目说明：
https://developers.cloudflare.com/workers/testing/miniflare/
Miniflare不是强化安全沙箱；官方建议在适当隔离环境（例如VM）内运行。
7. npm稳定版包资料：
https://www.npmjs.com/package/miniflare
当前stable为4.20260730.0；当前5.20261123.1-beta属于beta。v5 beta changelog移除fetchMock/createFetchMock，并移除旧d1Persist per-resource配置，改为统一持久化配置。
8. D1 Worker API：
https://developers.cloudflare.com/d1/worker-api/d1-database/
exec()可执行一个或多个查询；batch()有顺序执行及事务回滚语义说明。

版本决定：固定miniflare@4.20260730.0精确版本，并提交npm lockfile；不得使用latest或beta标签。实施前应再次确认该精确包版本的完整依赖解析与平台二进制可用性。

## 3. Worker49模块图静态核验

候选HEAD 69e6d87861c065d03075be92b98b7bd32f7e8679的Worker静态模块图共9个文件：

1. backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js（入口，ESModule）
2. backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-auth-adapter.mjs
3. backend/worker/V2.5-DEV-B1-CORE-AUTH-47/authorization.mjs
4. backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-handler.mjs
5. backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-service.mjs
6. backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-d1-adapter.mjs
7. backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-sql-plan.mjs
8. backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-d1-adapter.mjs
9. backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-sql-plan.mjs

静态imports递归核对完成：Worker.js导入5个本地模块；授权适配器再导入authorization.mjs；两个D1 adapter各自导入对应SQL plan；上述依赖没有发现额外动态import或npm模块依赖。8个被导入模块均为.mjs，Worker入口单独是.js但使用ESModule语法。

实施规格优先使用显式modules数组，9项全部声明type: ESModule，第一项为Worker.js；配置rootPath指向仓库根目录。此方案比仅使用modules:true更明确，不会把Worker.js误判为CommonJS。也可使用modules:true并以modulesRules将Worker.js匹配为ESModule，但不作为首选。

## 4. 外网拦截与运行环境安全

本批对9个模块作静态扫描：
- Worker.js发现2个全局fetch()调用点（订阅源抓取流程）。
- 其余8个依赖模块均未发现fetch()调用点。
- 9个模块均未发现connect()调用点。

推荐Miniflare v4配置组合：
- fetchMock: createFetchMock()；
- 初始化后立即调用fetchMock.disableNetConnect()；
- cf: false，关闭Miniflare默认请求CF对象时的外部获取行为；
- 不设置upstream、remote binding、外部service或Cloudflare账户配置；
- 只配置本地虚拟bindings，不从系统环境、Wrangler配置或Secrets发现凭据；
- 使用d1Persist: false，确保D1数据仅保存在实例内存中；每个测试独立创建Miniflare实例并在finally中dispose()。

边界说明：
- fetchMock.disableNetConnect()约束的是Worker全局fetch；Node测试进程自身的网络能力不是由它控制。
- Worker当前模块图没有connect调用点，但后续若新增connect、Socket或其他外部服务，必须重新审查拦截方式。
- Miniflare官方声明不是强化安全沙箱；因此执行测试的Node/workerd进程仍应放在操作系统级无外网容器/VM中。依赖包应在隔离执行前预先按lockfile准备；测试运行期间关闭外网。不能仅凭fetchMock就宣称整个主机网络被隔离。

## 5. D1 fixture与测试入口规格

候选迁移路径：
tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql
blob：6fd62f714d28aa867a55d98aa3f44a57b13db23e。

当前SQLite Worker测试夹具中已明确使用的最小前置表：
- app_entitlements(id, admin_user_id, device_id, created_at)
- app_free_grants(device_id, admin_user_id, created_at)，复合主键(device_id, admin_user_id)。

Miniflare测试实施时：
1. 为每个用例生成新的合成UUID作为本地Miniflare D1 ID；该ID仅作为模拟binding标识，不来自Cloudflare控制面。
2. d1Databases: { DB: syntheticUuid }创建DB binding。
3. d1Persist: false禁止持久化；不配置真实Wrangler文件或远端数据库。
4. await mf.getD1Database("DB")获取D1对象。
5. 使用D1 exec()创建上述最小前置表，再执行完整候选APP-GROUP-SYNC-002.sql。
6. 测试专用ACK hash guard只在本地模拟D1 fixture中创建，明确不属于候选migration。
7. 通过mf.dispatchFetch()调用Worker HTTP入口；使用getD1Database()读取结果行并验证回滚。
8. 每个测试使用独立Miniflare实例；无论通过/失败均在finally中await mf.dispose()。

测试文件建议：
backend/worker/V2.5-DEV-B1-CORE-AUTH-49/local-runtime-harness/worker-handler.miniflare.integration.test.mjs

隔离依赖建议：
- backend/worker/V2.5-DEV-B1-CORE-AUTH-49/local-runtime-harness/package.json
- backend/worker/V2.5-DEV-B1-CORE-AUTH-49/local-runtime-harness/package-lock.json
- 同目录README说明如何运行、外网隔离和D1非远端属性。
- package只精确依赖Miniflare 4.20260730.0；测试使用Node内置node:test/assert，不额外引入测试框架。

## 6. 尚未满足的实施前置

1. 仓库候选分支没有Wrangler配置、Worker部署workflow或可核实的compatibility_date。Miniflare文档指出默认compatibility date是较早日期；实施时不得无依据假定它与已部署Worker相同。需要先取得当前部署Worker的compatibility date（只读证据），或明确把测试标为采用独立测试日期、不可宣称生产配置一致。
2. Miniflare官方警告其不是安全沙箱。执行环境需有操作系统级出站网络阻断；若无法提供，测试不得运行。
3. 本批没有验证Miniflare 4.20260730.0在本项目实际OS/Node环境的workerd平台二进制能否安装/启动；实施时先做独立smoke test，再执行完整ACK矩阵。
4. D1模拟器对候选migration的兼容性尚未实际执行验证。SQLite Node测试通过不能替代这一步。
5. 用户主要通过手机协作；不得假设用户可在本机安装Node/npm。实施与运行需安排在有受控隔离能力的开发环境，且不得为此把D1凭据或网络权限加进CI。

## 7. 第706批范围与影响

- 只读取官方文档、npm版本资料和仓库候选源文件。
- 未新增package.json/lockfile、测试代码、配置或workflow。
- 未安装Miniflare/workerd；未运行smoke test。
- 未连接Cloudflare；未执行真实D1 SQL；未访问Staging/生产。
- 未读取/修改Secrets或bindings；未部署、未merge。
- 未修改Worker.js、APP、候选DDL/API、hash vectors或现有SQLite测试。
- 不实施异hash409、H2同代hash guard；APP跨重启hash稳定性证据仍不足。

## 8. 下一批建议

第707批先形成实施前置的只读核验结果：
1. 查明当前部署Worker的compatibility date是否有可信仓库外证据；若无，记录为未获证据，不接触Cloudflare凭据或线上操作。
2. 设计最小Miniflare smoke test配置与模块数组，先验证workerd启动、Worker import graph加载、D1 binding读写、fetchMock阻断未匹配外网请求、cf:false不触发外部CF读取。
3. 明确隔离运行环境可行性与依赖准备方式。
4. 只有上述门槛可复核后，才新增Harness文件；仍不接入现有CI，不触碰真实D1。
