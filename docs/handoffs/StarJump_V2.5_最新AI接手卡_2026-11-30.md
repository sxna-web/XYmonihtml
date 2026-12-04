# 星跃管理平台 V2.5｜最新 AI 接手卡（2026-11-30）

> 开始工作前先读AGENTS.md、功能基线、工具可靠性总方案、总进度和本卡指向的最近会话记录。

## 当前项目位置

- 仓库：sxna-web/XYmonihtml；归档分支：main。
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab；候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679。
- main/candidate仍diverged；禁止整体merge/cherry-pick。

## 最新批次

- 第731批报告：docs/audits/StarJump_Worker49第731批ABC差距矩阵负面复核与Readiness入口映射_2026-11-30.md
- 第731批会话：docs/handoffs/sessions/2026-11-30-731-worker49-matrix-negative-review-readiness-entrypoints.md
- 修订矩阵v0.1.2：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-readiness-gap-matrix-v0.1.2.json
- Matrix create commit：c307710ab2cb43a2db1140dad1bf9619f6a8b564
- Report create commit：a0af739e53ff1682dd57646bbfba938933704a8b
- Session create commit：96ab5a974f8c9ee04b7f7ef43639c5de3c0b05d3
- Progress update commit：1cb455197b7e23678f5c34859624e165d4dd5a25

## 第731批结论

- A 15张GET V2表依赖名称与Manifest 0.2.4完全一致；002候选4表/4索引/12 triggers仍只是静态DDL证据。
- app_card_group_mappings对A GET V2是条件optional：活跃CARD entitlement下缺表/查询失败会使card_groups_error=true、snapshot_complete=false；客户端必须保留last-known-good。它仍是C及CARD管理/history必需。
- B ACK依赖6张业务表+003 H2/H3 guards；C owner-transfer依赖11张业务表和shared catalog event storage；不应误读为继承完整GET V2 node/source业务表依赖。
- B/C继承关系在Matrix v0.1.2拆为shared_catalog_event_store + route-specific dependencies。
- A gate在appGroupsForDeviceV2入口、首个SELECT前；B gate在appGroupsAckForDevice入口、首个SELECT前；C gate在Worker wrapper调用adapter.transfer前，因为adapter先readRequest后才查表。
- CARD admin/history另有独立入口，当前table-name preflight不等于完整schema readiness。
- APP_HMAC_SECRET/SESSION_PEPPER只登记静态变量名和最低长度，未读取Secrets。
- 未连接D1、未执行SQL/PRAGMA/CI/SQLite/Node/Miniflare/workerd；未修改业务源码/DDL/tests/workflow；未部署/merge。

## 永久安全边界

- Batch77真实D1 default-deny；不连接/读写/迁移真实D1。
- 不读取Secrets/bindings，不部署Worker/APP，不merge/cherry-pick候选分支。
- 未经用户明确授权，不改候选Worker/API/APP/DDL/tests/workflow。
- 不擅自新增node_sync_logs扩列迁移。
- APP版本基线仍为6.00.50 DEV。

## 第732批唯一首要任务

独立反向核对Matrix v0.1.2：
1. 复核B ACK 6张表字段闭包与实际SQL逐项一致。
2. 复核C owner-transfer 11张表字段闭包、shared catalog trigger集合与候选adapter/plan一致。
3. 检查A optional CARD mapping degraded状态传播是否可能被客户端误读为完整快照。
4. 核对exact Worker bundle route inventory与A/B/C/sync-route gate合取，不改源码、不连接D1。
5. node_sync_logs三列继续UNKNOWN，Worker sync-route gate BLOCKED。

## 基础入口

- AGENTS.md
- docs/星跃管理平台V2.5_功能基线与权限验收规范.md
- docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md
- docs/星跃管理平台V2.5_开发进度与测试验收记录.md
- 最近会话：docs/handoffs/sessions/2026-11-30-731-worker49-matrix-negative-review-readiness-entrypoints.md
- 第730批报告：docs/audits/StarJump_Worker49第730批Evidence模板字段一致性与ABC静态差距矩阵审计_2026-11-30.md
- 人工采集模板：docs/backend/StarJump_D1只读SchemaEvidence采集交接模板_v0.1.1_2026-11-30.md
- Manifest：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.4.json
- Runtime record：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.2.json

## 第732批续接｜B/C字段闭包反向核对与Worker Route Gate合取（2026-11-30）

- 第732批报告：docs/audits/StarJump_Worker49第732批B字段闭包C转移依赖与WorkerRouteGate合取审计_2026-11-30.md
- 第732批会话：docs/handoffs/sessions/2026-11-30-732-worker49-bc-field-closure-route-gate-audit.md
- 报告 create commit：0c2995d3675878a4ea485638167b664e7c208b9e
- 会话 create commit：87b92f5b2ce2dd1ec11991cf45eda59eccbc6a08
- 总进度 update commit：c1f3899bf598f32feb85cec56ce8212bf465d276

### 第732批结论
- B ACK六张表字段闭包与Worker49 SQL静态匹配；不依赖GET-only groups/nodes/sources/CARD mapping表。003/H2/H3仍缺，result_hash跨进程稳定性未证明，B BLOCKED。
- C owner-transfer十一张表字段闭包与adapter/SQL plan静态匹配；完整old/new snapshot CAS、固定16 JSON binds、双边catalog events仍缺，C BLOCKED。
- shared catalog两表与六个共享trigger名称和Manifest候选002匹配；runtime UNKNOWN。
- A活跃CARD entitlement mapping失败会返回card_groups_error=true并令snapshot_complete=false；FREE-only/expired-only不会误报。APP客户端是否保留last-known-good仍UNKNOWN。
- Worker49包含sync commit和sync log routes，使用node_sync_logs三列；schema UNKNOWN、sync-route BLOCKED。整体Worker bundle仍BLOCKED。
- 无可确认Worker部署配置/线上bundle commit证据；CARD admin/history仅表名preflight，非完整schema gate。

### 永久边界保持
Batch77真实D1 default-deny；不连接D1、不执行SQL/PRAGMA/DDL/DML；不读取Secrets/bindings；不修改业务源码/DDL/tests/workflow；不部署、不merge/cherry-pick；不擅自新增node_sync_logs迁移。APP基线6.00.50 DEV。

### 第733批唯一首要任务
1. 只读检查CARD admin/history独立schema gate与A/B/C gate的依赖边界。
2. 从Worker49完整提取sync commit/log routes的表/列闭包，梳理整体bundle route gate合取。
3. 核对APP DEV-A2源码工件是否已在GitHub可读取；没有源码时不推测客户端snapshot_complete/last-known-good行为。
4. 保持只读，不实现readiness gate、不连接D1、不运行迁移。


## 第733批续接｜CARD独立Gate、Sync route闭包与DEV-A2归档核查（2026-11-30）

- 第733批报告：docs/audits/StarJump_Worker49第733批CARD管理独立Gate同步路由字段闭包与DEVA2归档核查_2026-11-30.md
- 第733批会话：docs/handoffs/sessions/2026-11-30-733-worker49-card-gates-sync-route-dev-a2-audit.md
- 报告create commit：effad5881ef5bbdc78e0cd25e02a39078fbfca27
- 会话create commit：a49317cc82408cfa7a3697f39b3196ff516e92ca
- 总进度update commit：3f9e7ba5fe6036659decfaf07541582ef8d2aaa7

### 第733批结论
- CARD admin/history现有三表名preflight不完整：CARD admin SQL还访问app_cards、app_groups、admin_vip_activations、admin_user_scopes、app_admin_catalog_state/events、admin_audit_events；history path还读取app_cards/mapping_history并写admin_audit_events。
- CARD admin与C owner-transfer独立gate；A CARD mapping是活跃CARD entitlement条件依赖；B ACK不直接依赖CARD mapping/admin/history。
- Worker49 sync routes为POST /api/admin/sync、GET /api/user/sync-logs、GET /api/admin/sync-logs、GET /api/admin/sync-tasks。核心表闭包含subscription_sources、source_ownership、source_approvals、subscription_sync_state、sync_tasks、sync_task_stage、sync_task_manifests、node_records、node_identity_aliases、node_sync_logs、admin_audit_events；条件目录事件依赖app_group_sources/app_groups/app_admin_catalog_state/events；另有source_quota辅助记录和admin_audit汇总记录。
- node_sync_logs三列trigger_kind/duration_ms/missing_nodes被commit INSERT及两个logs SELECT使用；schema UNKNOWN、sync-route BLOCKED。完整Worker49 bundle仍不能deploy-ready。
- DEV-A2 ZIP/PATCH在GitHub main目标路径均404；README仍要求上传。客户端last-known-good/hash/ACK实际行为UNKNOWN。
- 原始6.00.50 ZIP存在，blob SHA 176f88023962f27c759157f456cb85e0b295b563。

### 永久边界保持
Batch77真实D1 default-deny；不连接D1、不执行SQL/PRAGMA/DDL/DML；不读取Secrets/bindings；不修改业务源码/DDL/tests/workflow；不部署、不merge/cherry-pick；不擅自新增node_sync_logs迁移。APP基线6.00.50 DEV。

### 第734批唯一首要任务
1. 将CARD admin/history与sync route的字段、索引、唯一约束、FK、trigger要求整理成Matrix v0.1.3草案，保留v0.1.2原件。
2. 对照candidate migrations逐项检查覆盖情况，标明仅候选DDL、缺失和runtime UNKNOWN。
3. 继续只读；不实现readiness、不连接D1、不执行迁移。DEV-A2未上传时，客户端行为继续标UNKNOWN。


## 第734批续接｜APP DEV-A2 源码恢复与重建（2026-11-30）

- 第734批报告：`docs/audits/StarJump_APP_DEV-A2源码恢复路径与隔离重建入口核查_第734批_2026-11-30.md`
- 第734批会话：`docs/handoffs/sessions/2026-11-30-734-app-dev-a2-source-recovery-bootstrap.md`
- 原始 6.00.50 历史 Actions 工件已找回：run `46250684161` / artifact `15305393954`；SHA-256 `40f91b3731832441859f333fda075dac769318c0dba2a2ec7b3adc9be2121347`；ZIP integrity PASS。仅是原始基线提取工件。
- DEV-A1 patch 可读：main 路径 `app/versions/6.00.50/DEV-A1/StarJump-6.00.50-DynamicGroups-AB-DEV-A1.patch`，blob `da8af5212b0f55e1756fa25179eece5bc474f65c`。
- 隔离恢复分支：`recovery/starjump-dev-a2-rebuild-bootstrap`；workflow commit `a339c51b233cac218155538bc864e935dde8ab03`。尚无可核验 Actions run/artifact；不能称恢复成功。
- 下一优先：取得 DEV-A1 recovery artifact，核验 apply 和六项 unittest；然后以 DEV-A1 为基线重新实施 DEV-A2，使用新版本 SHA，不复用历史 DEV-A2 SHA。
- 仍保持：不修改 main APP 业务源码、不覆盖原始/DEV-A1；不连接真实 D1、不执行 SQL、不读取 Secrets、不部署、不 merge/cherry-pick。


补充：main 已增加 DEV-A1 手动恢复 workflow `.github/workflows/dev-a2-recovery-bootstrap.yml`，commit `c31f533414186fe4a399e63e2c02228cb7013641`，blob `935d3f9905a0f06bf8b5651eb357844c0cc2bc63`；尚未运行。下一步需在 GitHub Actions 页面点击 Run workflow，取得 DEV-A1 recovery artifact 后再重建 DEV-A2。


## 第735批续接｜DEV-A1恢复成功，准备重建DEV-A2（2026-11-30）

- 第735批报告：`docs/audits/StarJump_APP_DEV-A1恢复工件成功核验与DEV-A2重建准备_第735批_2026-11-30.md`
- 第735批会话：`docs/handoffs/sessions/2026-11-30-735-app-dev-a1-recovery-and-dev-a2-rebuild.md`
- 报告commit：`1bb900386a64bc6bb231af3daeea02eda5db404a`；会话commit：`5df9e2357682b7fb0593b864e1592bc1321b4492`。

### 已取得恢复工件
- 用户已点击手动workflow；Run `46362492204` SUCCESS；Job `141660576548` SUCCESS。
- Artifact ID `15351530659`，名称 `StarJump-6.00.50-DEV-A1-Recovered-Source`。
- 外层ZIP 2,245,567 bytes，SHA-256 `194d64cf90ae265f70ce59efc40387fba647491403bfd183d90cda1c5c95a69f`。
- 内层DEV-A1源码ZIP 2,375,001 bytes，SHA-256 `aec684469db825c323fc90851b386a4c9530e24f3215e69996065c3cdc1d361c`。
- 原始基线/DEV-A1补丁SHA校验与git apply --check通过；Workflow和本地Python回归均6/6 PASS。
- 当前容器源码路径：`/mnt/data/starjump-rebuild/dev-a1-src`。恢复包为新生成副本，不冒充旧历史ZIP身份。

### 第736批唯一首要任务
1. 从恢复的DEV-A1副本出发，制作DEV-A2文件级影响分析/实施清单，先读APP V2协议、Room v9 schema与DAO、Worker49契约及第664/666/671/695批记录。
2. 逐项实现：严格V2 DTO/parser、Room v10增量migration/映射表、管理员scope原子快照与LKG、generation ACK、tombstone 24h清理、ACK outbox持久化、WorkManager和触发点、FREE/CARD/expiry处理、手动节点隔离。
3. 重点补齐token query transport双端兼容评估、snapshot/result hash canonicalization固定向量、H3 result_hash跨进程持久化与重启重试测试；不将旧文档描述当成代码证明。
4. 分阶段测试后再生成新的DEV-A2 ZIP/PATCH和新SHA；不要复用历史DEV-A2 SHA。
5. 完整Gradle/Room instrumentation/真机/真实APP↔Worker测试保持单独待验；Batch77真实D1 default-deny、不连接D1、不执行SQL、不读取Secrets、不部署、不merge/cherry-pick。

DEV-A2尚未重建。不要要求用户重复上传源码；恢复副本已在当前工作环境，并保留GitHub Actions Artifact 30天。


## 第761批续接｜DEV-A2 Room v11、APP body transport 与源码包验收（2026-11-30）

- APP 候选分支：`feature/starjump-app-dev-a2-rebuild`；最新 APP 代码 commit：`82c2dc9dd5bc60033fabf6e208a2cb0a76643f57`。
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`；Worker body transport v1 与 H2/H3 冲突保护隔离 CI 已通过，未部署。
- APP Room v10→v11 additive migration：ACK outbox 增加可空 `canonicalAckBytes BLOB`，旧行保留 NULL；新增 H2 同代 hash/version 冲突拒绝与 H3 canonical ACK bytes/hash/version 一次性持久化 DAO 基础。
- APP API 层新增 groups snapshot POST、ACK POST 与 links POST；凭证统一放 JSON body（transport_version=1），links 原调用签名兼容，因此既有 ActivationActivity links 调用会走 POST。groups/ACK 尚未接入真实 Room apply/cleanup/重放业务链。
- 首次新测试失败是 Android JVM mock `JSONObject.put()` 不支持；已拆分纯 Kotlin `bodyCredentials()`，修正测试后通过。
- Actions Run `46422188244` / commit `82c2dc9...` **SUCCESS**：Room v11 KSP schema、Python/SQLite migration、Kotlin unit tests、Release Kotlin compile、patch apply/round-trip、ZIP integrity 和 SHA256。
- Artifact ID `15378628805`：`StarJump-6.00.50-DEV-A2-Rebuilt-Candidate`。源码 ZIP SHA-256 `96c0e75ef5038cec033fced20eb19d3638519f4a803968f33a1ef3bf59bb41a1`；patch SHA-256 `1b8011324ea4200c075fd7bcf229eb5c5523803aba2a4a8082c575eae773ece6`；外层 Artifact SHA-256 `82ba25acd24325eae1d0f4eadb77631251a297a4ca56c3f81adc6fb31aa272a5`。已下载至隔离环境并复核 ZIP integrity 与内层 SHA256SUMS。
- 第761批实施记录：`app/versions/6.00.50/DEV-A2/rebuild-overlay/IMPLEMENTATION-PLAN.md`；会话记录：`docs/handoffs/sessions/2026-11-30-761-app-room-v11-h2-h3-persistence.md`。

### 下一批首要任务（第762批）
1. 先按协议冻结门槛核对 P2/H1/H2/H3 canonicalization 固定向量；不得在没有 golden vectors 时生成/猜测 snapshot_hash 或 result_hash。
2. APP 端实现安全的完整快照事务与 last-known-good：管理员 scope + generation 单调、节点/分组映射、跨管理员隔离、快照不完整时零写入；先设计并测试，不允许直接把解析成功等同于应用成功。
3. 依据 DEV-A1 原始节点导入/URI parser 复用已有协议解析器，完成远端节点到 ProxyEntity 的明确映射；不允许把未知 URI 或不支持协议静默写入错误类型。
4. 事务提交后才允许生成/发送 H2；H3 仅在 delete_after 到期且本地清理完成后写入不可变 outbox；后续 WorkManager 按原始 bytes 重放。
5. APP groups snapshot 与 Worker POST body transport 进行隔离契约测试；真实 D1、生产 Worker、Secrets、部署和 main merge 仍禁止。

### 当前真实状态
- P1 基础与源码/补丁包隔离 CI：PASS。
- P2 canonicalization 双端冻结：BLOCKED / NOT FROZEN。
- P3 快照事务/LKG/H2 网络回执：NOT IMPLEMENTED。
- P4 H3 清理/持久 outbox/WorkManager 重放：NOT IMPLEMENTED。
- 真机、Room instrumentation、正式 APK、真实 APP↔Worker staging 联测：NOT VERIFIED。


## 第762批续接｜Worker body transport 安全边界补强（2026-11-30）

- Worker 分支 `feature/starjump-worker-dynamic-groups-ab` 最新实现 commit：`c271892d5b0032fb8c985f02ac93f12f539769d2`。
- Worker Auth49 run `46424308154`、Schema run `46424308158` 均 **SUCCESS**。
- body reader 强制 JSON Content-Type；snapshot/links 32 KiB、ACK 64 KiB，按流字节数与解码后字节数双重限制。
- transport_version 必须为 JSON number 1；device_id/token 不 trim；空白值拒绝；token 精确去重；URL/body 混用返回 `CREDENTIAL_TRANSPORT_CONFLICT`。
- Groups snapshot 和 ACK body 允许空 token list，以兼容无卡密的 FREE-only 设备；仍由服务端 FREE grant 授权。Links 保持至少一个 entitlement token，不允许 FREE grant 访问 Links。
- 新增覆盖 FREE-only snapshot/ACK、links 空 token拒绝、32 KiB snapshot 与 64 KiB ACK body 上限等集成测试。
- 该 FREE-only 空列表语义是对早期 transport draft 通用 token 1–100 条款的业务兼容细化，需回到协议候选文档评审；不能扩大 Links 权限。
- Worker 与 APP 仍仅候选分支；没有真实 D1、生产 Worker 部署、Secrets 修改或 main merge。

### 最新候选状态
- APP 候选代码 commit：`82c2dc9dd5bc60033fabf6e208a2cb0a76643f57`；APP Actions run `46422188244` SUCCESS，Kotlin tests、Release Kotlin compile、patch round-trip 与源码包校验通过。
- APP 文档同步后的验证 run `46423298498` SUCCESS。
- APP Artifact ID `15378628805`；source ZIP SHA-256 `96c0e75ef5038cec033fced20eb19d3638519f4a803968f33a1ef3bf59bb41a1`；patch SHA-256 `1b8011324ea4200c075fd7bcf229eb5c5523803aba2a4a8082c575eae773ece6`。
- 下一首要任务仍是 P2/H1/H2/H3 双端固定向量与完整快照事务/LKG；未冻结摘要算法前不得生成或提交 H1/H2/H3 hash。


## 2026-12-02｜DEV-A2 UI 第 3 批：顶部状态胶囊 + 自动连接

- 最新会话记录：`docs/handoffs/sessions/2026-12-02-startup-capsule-and-auto-connect.md`；上一批现状：`docs/handoffs/sessions/2026-12-02-starjump-status-and-next-batch.md`。
- 代码 commit：`d54f950`，分支 `ai/room-apply`（已推送）。
- 本批实现负责人需求 19/20/21：胶囊（获取 → 测速 n/m → 自动连接、失败重试）、测速完成后未连接自动连最优节点；未改 MainActivity/layout_main.xml，未碰 Worker/D1。
- CI：Signed APK Run `46854497542` SUCCESS（run36 = 6.00.80，签名/v2/zipalign 通过）；JVM Gate Run `46854495961` 在 Room KSP 步骤早期失败且失败日志为旧提交，重跑 `46856219681`（commit `ddbbe10`，仅多 workflow 日志改动）SUCCESS。
- 安装包：Run `46854497542` 的 Artifact `starjump-6.00.50-dev-a2-run36-arm64-v8a-signed`（需登录下载；无公开 prerelease）。
- 真机、VPN 授权、自动连接后 ↑↓ / 域名回退：未验证。


## 2026-12-02｜6.00.80 实测问题修复（6.00.82）

- 最新会话记录：`docs/handoffs/sessions/2026-12-02-refresh-speeds-failover.md`。
- 代码 commit：`f054453` + `d721620`；分支 `ai/room-apply` 已推送。
- 修复：同步提交后无条件重绘当前分组并触发测速、DB 变化兜底 watcher、页面 onResume 必刷新；恢复 speedInterval 默认 1000（全新安装为 0 导致 ↑↓ 全 0）；不可用节点自动切换（同地区优先，其次最低延迟）并新增「已连接·不可用」徽标。
- CI：JVM Gate run 48 SUCCESS；Signed APK run 38 SUCCESS = **6.00.82**，Artifact `starjump-6.00.50-dev-a2-run38-arm64-v8a-signed`（ID `15594244838`）。
- 另修好 JVM 门禁失败日志一直是旧提交内容的管线问题（新日志写在仓库内被状态分支检出覆盖）。
- 真机验证仍缺：胶囊/自动测试/自动连接/↑↓ 数值/热切换。


## 2026-12-02｜6.00.82 实测问题修复（6.00.83）

- 最新会话记录：`docs/handoffs/sessions/2026-12-02-faster-sync-and-ux.md`；上一批：`2026-12-02-refresh-speeds-failover.md`。
- 代码 commit：`a91c64e`，分支 `ai/room-apply` 已推送。
- 内容：主进程内联同步（新增 `StarJumpCatalogSyncRunner`，去掉 WorkManager 唤醒延迟）；激活成功 2.2s 自动回主页 + 「回到主页」按钮；侧边栏卡密/教程改为不可勾选动作项（修二次点击）；当前分组标签绿点；切换节点 Toast 提示。
- CI：JVM Gate（`a91c64e`）SUCCESS；Signed APK run 39 SUCCESS = **6.00.83**，Artifact ID `15601406218`。
- 提示：查询 GitHub API 会触发 60/小时限流，状态改用 `raw.githubusercontent.com/.../ci-status-jvm/status/dev-a2-jvm-latest.txt` 与运行页 HTML。
- 负责人 2026-12-02 20:27 真机反馈：“可以了，丝滑体验”，本批整体验收通过（未逐项留数据）。


## 2026-12-02｜激活页改版（6.00.84）

- 代码 commit：`8fc6dbd`（`ai/room-apply`）；会话记录见 `2026-12-02-faster-sync-and-ux.md` 追加段。
- 右上角「免费使用」+ 详情卡片（管理员/免费分组/有效期）；渐变背景与统一圆角；绑定管理员后自动领取。
- CI：JVM Gate run `46882115918` SUCCESS；Signed APK run 40 = **6.00.84**，Artifact ID `15602689103`。
- 需求清单剩余主线：购卡页 + 超管可配置入口（需后端/后台授权）、多域名池、代理常开+国内外分流、节点故障通知栏、图片导入分组。


## 2026-12-02｜第三方订阅失败仍保留分组（6.00.87）

- 代码 commit：`38c5253`（`ai/room-apply`）；会话记录同上文件追加段。
- 0 节点的用户订阅分组不再被过滤：主界面标签与「分组」页都保留，可再次刷新。
- CI：JVM Gate SUCCESS；Signed APK run 43 = **6.00.87**（Artifact ID `15608372435`）。
- 未解决：第三方订阅请求本身“总是失败”的真实原因，需失败提示文本/日志。


## 2026-12-02｜主界面刷新按钮修复（6.00.88）

- commit `8b620f4`；JVM Gate SUCCESS；Signed APK run 44 = **6.00.88**（Artifact `15609253404`）。
- 刷新图标：星跃组→目录同步；用户订阅→刷新当前组；本地组→刷新全部订阅。
- 待办：①第三方订阅拉取失败原因（要失败提示）；②购卡入口需 Worker 下发（后台已有 purchaseEdit/purchaseLinkLimit），未激活时的公共入口需确认。


## 2026-12-02｜侧边栏卡片与购卡入口（6.00.89）

- commit `1d081dc`；JVM Gate SUCCESS；Signed APK run 45 = **6.00.89**（Artifact `15612816895`）。
- 侧边栏顶部卡片（我的卡密/齿轮/购卡）+ 未激活时主页购卡横幅；购卡 URL 先读 `purchase_url` 偏好，缺省用公共百度链接。
- 下一步：Worker 候选接口下发管理员购卡链接与超管公共链接（用户已授权候选代码，不部署）；App 端点接入。


## 2026-12-02｜侧边栏卡片美化 + 按管理员预置购卡入口（6.00.90）

- commit `44a59c3`；JVM Gate SUCCESS；Signed APK run 46 = **6.00.90**（Artifact `15616636720`）。
- 卡片加高加宽、我的卡密按钮化、去齿轮、状态栏 inset；`assets/starjump_prefill.properties` 支持按管理员预置购卡链接。
- 构建：Actions 手动运行 DEV-A2 Signed APK，`purchase_url` 填 VIP 链接即可产出专属分享包。


## 2026-12-02｜激活页购卡、更新后自动测速、源码 ZIP（6.00.91）

- commit `0870c91`；JVM Gate SUCCESS；Signed APK run 47 = **6.00.91**（APK `15619670729`，源码 ZIP `15619860471`）。
- 手动单 VIP 分享包：workflow_dispatch 的 `purchase_url` 输入；公共包方案待实现（Worker 公开按编号查询）。
- 第三方订阅“更新后不拉节点”仍待失败提示文本定位。


## 2026-12-03｜节点行徽标精简（6.00.92）

- commit `1a0b413`；Signed APK run 48 = **6.00.92**（`15629930780`，源码 `15630215439`）。
- 徽标只留状态；上下行在卡片底部行，已连接节点绿色。
- 下一步：公共包购卡入口（Worker 公开按编号查询 + App 接入）。


## 2026-12-03｜后台 1.4.72 / Worker VIP 规则批次

- 最新会话记录：`docs/handoffs/sessions/2026-12-03-admin-1.4.72-vip-rules.md`。
- 当前候选：后台 1.4.72（只读模式、到期影响面板、超管用户实时列表）；Worker 7 天宽限、续费立即恢复、到期/失活/恢复邮件、超管用户字段。
- 状态：**已部署** Worker + Pages（admin.xingchi.work 已显示 V1.4.72）；未提交 git；邮件/Cron 未实测。
- 续费闭环已接真实接口：管理员用管理员 VIP 卡密在 VIP 页续费；超管可生成/查看真实卡密。
- 原线上无 Cron；已加每日 09:00（北京）维护+提醒任务，`CRON_SYNC=0`。首次执行 2026-12-04 09:00。
- 超管工具：用户列表可直接加 VIP；管理员 VIP 卡密可停用未使用卡；「运行到期维护」可立即触发失活/恢复与邮件；总后台可审核待审核订阅源；单页转换已接真实 `/api/convert`，超管可配置多域名轮换。
- 后台 APP 卡密页已接真实 Worker 数据（列表/生成/禁用/删除/导出，VIP 过期只读）；APP 用户、设备、订阅源、节点、节点分组、概览实时条已接真实数据；图表与转换统计仍本地演示。
- 下一步：部署 Worker + Pages 并验证 `/api/user/vip/impact`、`/api/super/users`；补 APP 失活卡密提示。


## 2026-12-04｜APP 6.00.93 免费时长/弹窗广告/更新（patch 01–04）

- 分支 `ai/app-693-ads`；93 源码 ZIP + `patches/01-update-check … 04-popup-ad` + `.github/workflows/starjump-app-693-signed.yml`。
- 已实现：强/软更新弹窗；免费时长/分享+5h/广告+5h（每天各 2 次）；免费页弹窗广告（管理员优先、超管兜底、倒计时或下载关闭）。
- Signed APK run 8 已产出（构建 run `47317664799`），APK 直链 `https://admin.xingchi.work/dl/starjump-6.00.93-ads.apk`。
- 细节见 `docs/handoffs/sessions/2026-12-03-admin-1.4.72-vip-rules.md` 第 28 节。


## 2026-12-04｜APP 6.00.93 patch 05：真实连通检测 + 离线缓存（当前批次）

- 最新会话记录：`docs/handoffs/sessions/2026-12-04-app-693-live-check-offline-cache.md`。
- 分支 `ai/app-693-ads`，补丁提交 `59c0f16` / 横幅修正 `9ee96c8`；新增 `patches/05-live-check-and-offline-cache.patch`。
- 内容：连上后真实 URL 复查（前台每 60s，连续 2 次失败按同地区→最低延迟切换）；同步失败保留旧数据 + 「离线/同步失败 · 数据来自 X 前」横幅 + 联网自动重试 + 手动「检测当前连通」菜单。
- 无 Worker/D1/接口改动。
- 构建：run `47338492544`（run_number 11，head `b0278b3`）Build+Sign 全 success；APK 在 `Download/DSH-Go/starjump-6.00.93-livecheck-offline.apk`，并推送到 `artifacts/starjump-693` 分支；本机无 JDK，未本地编译；未真机验证。
- 交付链路：`gh release create` 实际未生成 Release（run10 404），改为 workflow 推送 APK 到 `artifacts/starjump-693` 分支供匿名下载。


## 2026-12-04｜APP 6.00.93 patch 06：免费分组节点位广告

- 记录：`docs/handoffs/sessions/2026-12-04-app-693-node-ad.md`；分支 `ai/app-693-ads`，提交 `07e2169`。
- 免费分组页新增紧凑节点位广告（管理员优先、超管兜底、10 分钟缓存、当天可关、点击打开链接）；免费判断用 `starjump_remote_group_map.mode == "free"`。
- run13 SUCCESS；APK `Download/DSH-Go/starjump-6.00.93-nodead.apk`（SHA-256 `1d60f49c…d56866e`）。
- 工作流新增：失败时把 Gradle 日志推到 `artifacts/starjump-693-logs` 分支（本机无 GitHub 令牌）。
- 下一步：剩余路线里仅剩 后台保活+自动切换+通知栏、APP 下载页、真实环境 VIP/邮件验证；另需真机验收 05/06。


## 2026-12-04｜APP 6.00.93 patch 07：后台保活 + 通知栏

- 记录：`docs/handoffs/sessions/2026-12-04-app-693-keepalive-notification.md`；分支 `ai/app-693-ads`，提交 `778e4de`。
- 保活：文件开关（默认开）、`onTaskRemoved` 3 秒后 AlarmManager 拉起（`StarJumpRestartReceiver`）、开保活自动打开开机自启、连接后每日电池优化白名单提示。
- 通知：不可滑掉（`setOngoing`）、新增「重连」动作；节点页菜单「后台保活：开/关」。
- 构建 run14 SUCCESS；APK `Download/DSH-Go/starjump-6.00.93-keepalive.apk`（SHA-256 `e58950d5…a239f2`）。
- 下一步：真机验收 05/06/07；剩余路线只剩 APP 下载页与真实环境 VIP/邮件验证。


## 2026-12-04｜APP 6.00.93 patch 08：节点页菜单顺序

- 记录：`docs/handoffs/sessions/2026-12-04-app-693-menu-order.md`；提交 `2c010d4`。
- 前三项：网络连通性测试 / 从剪贴板导入 / 扫描二维码（浅紫文字底色）→ 添加服务器配置（子菜单去掉前两项，其余不变）→ 其余原顺序。
- run15 SUCCESS；APK `Download/DSH-Go/starjump-6.00.93-menu.apk`（SHA-256 `a9414e0c…144493f`）。


## 2026-12-04｜APP 6.00.93 patch 09：版本与下载页

- 记录：`docs/handoffs/sessions/2026-12-04-app-693-update-page.md`；提交 `7307f60`。
- 侧边栏「版本与下载」→ 当前版本、最新版本/说明、浏览器下载、重新检查；修复更新弹窗 `version_name` 字段。
- run16 SUCCESS；APK `Download/DSH-Go/starjump-6.00.93-updatepage.apk`（SHA-256 `1e99134f…8cc18cd3`）。


## 2026-12-04｜APP 6.00.93 真机验收（部分）

- 记录：`docs/handoffs/sessions/2026-12-04-app-693-device-checks.md`；vivo V2301A / Android 16，run16 包。
- 已确认 08 菜单顺序+浅紫底、09 版本与下载页、05 检测入口、07 通知按钮与常驻。
- 待手动：05 离线横幅/自动切换、06 节点广告（需后台配置）、07 划掉任务保活、电池优化弹窗。


## 2026-12-05｜APP 6.00.93 patch 10：后台保活引导

- 记录：`docs/handoffs/sessions/2026-12-05-app-693-keepalive-guide.md`；提交 `ea33264`。
- 真机：vivo 划掉任务＝强制停止，补丁 07 的自动拉起无法执行；改为引导用户开「始终开启 VPN / 自启动 / 电池白名单」。
- run17 SUCCESS；APK `Download/DSH-Go/starjump-6.00.93-keepalive2.apk`（SHA-256 `69bcc30f…c5d8b2f`）。


## 2026-12-05｜产物命名规范（6.00.94 起）

- 记录：`docs/handoffs/sessions/2026-12-05-app-naming-convention.md`；提交 `0d453ce`。
- 以后每个补丁先改 `app/versions/6.00.93/release-version.txt`（VERSION_NAME +0.01、VERSION_CODE +1），产物叫 `xingyue-<版本>.apk`，Release 标签同名；源码导出包用 `xingyue-<版本>-source.zip`。
- 当前最新：`xingyue-6.00.94.apk`（run20，SHA-256 `665b229a…4ee21b8e`）。


## 2026-12-05｜后台保活：用户决定不再处理

- 真机（vivo V2301A / Android 16）按引导设置后划掉任务仍不恢复；用户放弃该功能。
- 保留补丁 07/10 现状，不再投入；不要把「保活」列为待办。


## 2026-12-05｜APP 6.00.95：失活卡密提示（补丁 11）

- 记录：`docs/handoffs/sessions/2026-12-05-app-693-card-inactive.md`；提交 `68da858`。
- 服务端 `code` 贯穿到策略：授权类错误 → `WAIT_FOR_USER`；横幅/启动提示「授权已失效 · 节点停止更新 · 点此续费」并可直达续费。
- run21 SUCCESS；`xingyue-6.00.95.apk`（SHA-256 `1a9cbc56…ad9132b`）。


## 2026-12-05｜APP 6.00.96：分享入口 + 卡密语义修正（补丁 12）

- 记录：`docs/handoffs/sessions/2026-12-05-app-693-share-and-card-semantics.md`；提交 `22abd58`。
- 侧边栏「分享给朋友」：下载地址 + 管理员编号，系统分享面板。
- **业务概念（重要）**：失活 = 未激活卡密因管理员后台到期超 7 天被暂停，续费后自动恢复；过期 = 卡密自身有效期到。APP 已按此分开提示。
- run22 SUCCESS；`xingyue-6.00.96.apk`（SHA-256 `ef566c1a…9ee6215fe`）。


## 2026-12-05｜APP 6.00.97：卡密短提示（补丁 13）+ 全量链接

- 记录：`docs/handoffs/sessions/2026-12-05-app-693-short-card-messages.md`；提交 `9e88de4`。
- 用户端：失活「卡密已失活，可稍后再试或请联系管理员处理」；过期「卡密已过期，请更换卡密」；详细原因只在后台/邮件。
- 最新包：`xingyue-6.00.97.apk`（SHA-256 `cd3e186a…b91402f`）。
- 链接：后台 https://admin.xingchi.work/ · API https://api.xingchi.work/health · 最新包 https://raw.githubusercontent.com/sxna-web/XYmonihtml/artifacts/starjump-693/xingyue-latest.apk · 产物分支 https://github.com/sxna-web/XYmonihtml/tree/artifacts/starjump-693


## 2026-12-05｜后台转换页改造已上线

- 记录：`docs/handoffs/sessions/2026-12-05-admin-converter-batch.md`。
- Worker 已部署：单链接 UA 自适应、VIP 正则、parse_only、nodes 返回；非 VIP 服务端也只保留一种格式。
- Pages 已部署：通用链接、节点框+复制全部、分组入口、单选限制、线上版本发布面板、帮助中心「超管」。
- D1 `releases` 已写入 6.00.97（625）与 `xingyue-latest` 直链；APP 分享/更新已指向最新包。
- 未验证：VIP 真机正则/多选。
