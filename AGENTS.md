> ## ⚠️ 2026-12-01 16:42｜多 AI 协作通告（最高优先级，先读）
>
> 1. 当前仓库有 **3 个 AI 并行作业**（守门 AI / AI-B / AI-C，见根目录 `COORDINATION.md`）。
> 2. **当前事实源已迁移到根目录 `STATUS.md`**；`docs/handoffs/*最新AI接手卡*` 自本日起**降级为历史检索，不再追加**，也不得作为“当前状态”依据。
> 3. **`main` 只由守门 AI 合并**；其他人只推自己的分支；推送被拒时 `fetch` + `rebase`，禁止 force push。
> 4. 每批开始读 `COORDINATION.md` 的「正在进行的锁」，结束在「通告」区追加一行。
> 5. 生产边界不变：真实 D1 / Cloudflare / Secrets / 部署 / PR merge 均需负责人明确授权。
>
> 以上 5 条与下文任何“追加接手卡 / 每批更新接手卡”的旧规则冲突时，**以本节为准**。

# 星跃管理平台仓库协作规则（所有 AI 必须遵守）

本仓库包含星跃管理平台项目资料及相关实现。任何 AI、自动化代理或开发人员开始工作前，必须先阅读本文件。

## 仓库文件归类规则（强制）
- 后续新增文件必须归入对应模块文件夹；版本更新必须放在同一模块的版本目录中，不得散放根目录。
- 原始版本和历史版本必须保留，不得直接覆盖；二进制文件不能通过 UTF-8 文本接口搬运。
- 具体目录结构和版本命名遵循 docs/星跃项目仓库目录归类与版本更新规范.md。

## 必读资料
1. `docs/星跃管理平台V2.5_功能基线与权限验收规范.md`：项目身份、业务规则、权限边界、数据生命周期、开发阶段和验收基线。
2. 如果任务涉及其他模块，继续阅读该模块文档及现有源码、测试和数据库结构。

## 每次任务的强制要求
- 先阅读相关文档，再检查当前代码；不能仅凭对话摘要或旧记忆直接修改。
- 明确区分“需求已确认”“建议待确认”“已实现”“已测试”“已部署”。
- 先核对现有 D1、Worker、API、前端调用和部署配置。
- 不得擅自创建、删除、迁移、重建或清空正式 D1 表、字段、索引、外键和约束。
- 不得未经用户明确授权部署生产环境、执行破坏性 SQL 或更改线上密钥/环境变量。
- 不得推翻已有架构或重写无关模块；优先最小范围、向后兼容的修改。
- 服务端必须执行身份、操作和数据归属授权；前端隐藏按钮不构成安全措施。
- 敏感订阅 URL、卡密、令牌、密钥、数据库凭证不得写入公开文档、日志或 Git。
- 不得将模拟页面或未经测试的代码宣称为已完成。
- 先提交影响分析、修改计划、数据库影响、风险、回滚和测试计划，再实施。
- 完成后说明修改文件、测试证据、未完成事项，并更新相关文档和变更记录。
- 规则冲突或待确认事项必须询问用户，不得自行猜测。

## AI 开始任务时必须先向自己确认
“我是否已阅读本文件和任务相关文档？是否检查了当前源码与 D1 结构？本次改动是否获得授权？是否会影响现有数据或生产环境？是否有可验证的测试与回滚方案？”

若任一答案不明确，先核查或询问，不得直接实施。


## 工具可靠性与跨会话连续性（新增强制规则）

开始任务前，除本文件和功能基线外，还必须读取：
- `docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md`
- `docs/星跃管理平台V2.5_开发进度与测试验收记录.md`
- 当前任务对应的最新模块文档和批次接手卡。

每次工具调用必须遵循总方案的调用前预检、调用后校验和失败分类。写操作超时/返回不确定时，必须先检查远端实际状态，不得盲目重发。工具调用失败不得报告为成功；没有实际测试证据不得标记已测试；没有线上部署证据不得标记已部署。

每批结束必须更新总进度、批次交付记录和下一会话接手卡。会话切换时以仓库当前内容和 SHA 为准，不得只依赖模型记忆或聊天摘要。若本规则与更高优先级的用户最新明确授权冲突，记录并遵守用户最新授权，但不得突破生产安全边界。


## 最新会话接手卡（强制读取）
每次开始新会话/新批次，除上述资料外，必须先读取：
- `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-12-01.md`

该文件是最新交接入口，不取代功能基线、总进度和模块原始资料。每批结束必须创建/更新下一版接手卡，并在本文件中将“最新接手卡”路径更新为最新文件。若仓库中存在更新日期或版本更高的接手卡，以最新文件为准；不得继续使用旧接手卡中的状态作为当前事实。

**自动读取边界：** 本规则可约束已连接并读取本仓库的 AI/代理，但不能从 GitHub 强制所有未连接仓库的外部 AI 自动访问。若 AI 未自动读取，用户应在新会话首条消息粘贴仓库地址并要求“先读 AGENTS.md 和最新接手卡，再继续”。不得声称 GitHub 能强制所有 AI 自动读取。

## 跨会话历史自动归档（用户特别强调，最高优先级协作要求）

目标：即使用户直接开启新会话、更换 AI 或旧会话上下文不可用，后续接手者也能从 GitHub 恢复上一会话的真实工作历史，不能只留下最终结论。

### 必须执行的记录时机
- **每个有实质进展的工作阶段完成后立即记录**，不等整批任务结束：包括代码/文档修改、关键设计确认、测试结果、失败与排障、发现阻塞或风险、版本交付。
- **每次会话准备结束、用户表示要换会话/另开会话/暂停时，必须执行一次会话交接归档**：将本会话从上次归档点之后的工作、决定、尝试、失败、未完成事项和下一步写入 GitHub。
- 若会话突然中断、工具不可用或写入失败，下一次恢复时第一优先补记缺失历史，并明确标记“补记”及实际记录日期；不得伪造原始发生时间或提交时间。
- 不得只更新总进度中的一句话。应保留可追溯的会话记录/批次记录，并更新最新接手卡索引。

### 会话记录必须包含
1. 会话记录日期、批次/版本、对应 GitHub commit SHA；
2. 本会话目标、用户新增/确认/修正的要求；
3. 实际执行的操作及文件路径；明确区分计划、尝试、成功、失败；
4. 测试命令、运行环境、真实结果和证据；未执行的测试明确写“未执行”；
5. 关键决策及其理由、被否决方案和兼容性约束；
6. 未完成事项、阻塞、风险、待用户确认项；
7. 回滚方式、下一会话第一优先任务；
8. 数据库/API/Worker/APP/部署状态，逐项标记，不得混淆。

### 跨会话交接操作
- 每次归档都更新 docs/星跃管理平台V2.5_开发进度与测试验收记录.md，并创建独立、日期/批次可识别的会话记录文件（建议放 docs/handoffs/sessions/）。
- 同步更新 docs/handoffs/ 下的最新 AI 接手卡，写明最新会话记录文件路径和 commit SHA。
- 更新 README 或 AGENTS 中的“最新接手卡”入口（仅当接手卡路径变化时）。
- 写入 GitHub 后必须重新 fetch/read-back，核对文件内容和 commit SHA；未核对不得声称归档成功。
- 新会话第一步必须读取 AGENTS、最新接手卡、接手卡指向的最近会话记录、总进度和任务相关文件；以 GitHub 当前 main 分支为准。

### 自动化能力边界（必须如实说明）
本规则要求 AI 在每个可执行阶段主动归档，但 GitHub 指令本身不能让 AI 在会话之外后台运行，也不能保证在会话被突然强制终止前自动提交。若未能写入 GitHub，必须在对用户的最后回复中明确标注“尚未归档”，并提供待补记录要点；不得说“已自动保存”。用户开启新会话时，遵循上述首步恢复并补记。

## APP 源码版本基线锁定（2026-11-29｜强制）

- 后续 APP 开发唯一基线为 **6.00.50 DEV**，目标源码包路径：`app/versions/6.00.50/StarJump-6.00.50-source.zip`。
- 6.00.47 和 6.00.48 均为只读历史版本；不得让 AI、脚本或构建工作流在二者之间自动选择，也不得覆盖/删除原始版本。
- 6.00.50 源码包已生成并交付用户，但截至本规则提交时尚未上传到 GitHub（二进制上传受当前连接能力限制）。若目标 ZIP 尚未出现在仓库，下一位 AI 必须先请用户上传该 ZIP；不得假称文件已在 GitHub，也不得退回修改 47/48。
- 版本锁定与差异证据：`docs/app/versions/6.00.50/APP_版本基线锁定与DEV交付报告_2026-11-29.md`。
- 本次独立会话记录：`docs/handoffs/sessions/2026-11-29-app-650-version-lock-and-dev.md`。
- APP 6.00.50 的 Android 构建入口：`.github/workflows/starjump-app-650-build.yml`。仅当版本 ZIP 已上传后运行；CI 成功不替代真机、Room instrumentation、D1/API 或生产验收。
- 6.00.50 仍是 DEV 源码包，不是已签名/已验证 APK；不得将未运行的构建工作流写成构建成功。


## 2026-11-29｜6.00.50 ZIP 已上传与构建状态更正

以下事实覆盖本文件中关于 6.00.50 ZIP 尚未上传/尚未进入 GitHub 的旧记录：
- 6.00.50 源码 ZIP 已存在于 `app/versions/6.00.50/StarJump-6.00.50-source.zip`（main）。
- ZIP Git blob SHA：`176f88023962f27c759157f456cb85e0b295b563`；与交付包 SHA-256 `1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`、2,355,724 bytes 的身份核验已完成。
- GitHub Actions 构建运行：`46184869195`；job：`141102408156`；head SHA：`84546b5042ae2fafd84b8574f662ba21e0f60c04`。
- 最近核验时，源码校验解压、Java 21、Go、Android SDK、LibCore AAR 构建/校验、Gradle assets 初始化均成功；`Assemble ARM64 OSS release APK` 仍 in_progress；APK 元数据校验与 Artifact 上传尚未开始。当前没有可下载 APK Artifact。
- 旧记录中“ZIP 尚未上传、GitHub 目标路径 404、需用户上传”的描述仅作为历史记录保留，不再代表当前状态。
- 未取得 APK Artifact 前不得声称构建成功；未完成设备验证前不得声称可正式发布。


## 2026-11-29｜6.00.50 CI 构建完成，但 APK 未签名（当前最高优先状态）

- Actions run 46184869195 最终 success；Gradle BUILD SUCCESSFUL。
- Artifact ID 15279088043，Artifact ZIP SHA-256 `3cad5e0e570fea6ba65a58a7f427fb7ebdf258efe7fefaff538644919fc42a25`。
- APK metadata：`com.xingyue.app` / `6.00.50` / versionCode `360` / label `星跃` / ABI `arm64-v8a`。
- 下载后 APK 大小 17,023,200 bytes；APK SHA-256 `ff0e1609cc3fd4cbc8f5cccb55dcdcfe7ee975225cde38f3ba681837e7ef747b`；Artifact 内校验文件验证 OK，ZIP 完整性 PASS。
- **阻塞：APK 未签名。** APK 内无 v1 签名文件、无 APK Signing Block（v2/v3）；Actions 日志的 `LOCAL_PROPERTIES` 为空。该 Artifact 不是可安装交付包，不能发布或要求用户安装。
- 下一步必须先确认用户是否已有长期发布 keystore；没有则需用户明确同意生成新的发布密钥。私钥不得提交公开仓库。随后配置 Actions Secrets、Gradle 签名，并增加 `apksigner verify` 门禁，再重新构建。
- 未生成/修改密钥；未部署、未改 Worker/D1/Cloudflare、未执行 DDL/DML、未合并 PR；真机测试未执行。
- 独立会话审计记录：`docs/handoffs/sessions/2026-11-29-650-ci-build-apk-unsigned-audit.md`，commit `0344ad626df626179935082546fe4a32a7d1d52e`。


## 2026-11-29｜动态分组 A+B 专项读取要求

凡继续 StarJump APP 6.00.50 动态分组任务，除本文件原有必读资料外，必须读取最新 AI 接手卡中的动态分组 A+B 补充，以及该补充指向的主设计、DEV1 源码补丁报告、Worker B DDL 候选报告和最近会话记录。必须重新核对 GitHub main 与候选分支当前 head、DEV1 ZIP 本体及 SHA；不能仅依赖报告或聊天摘要。

用户明确废弃五个固定槽位和 APK 固定静态订阅 URL。新实现不得恢复这些机制；历史本地分组、节点和规则不得擅自覆盖/删除，但也不得自动认领为新远端动态组。A（APP 动态目录/原子同步）与 B（Worker generation/tombstone/24h cleanup/ACK）必须使用同一身份与版本契约。DEV1 基础补丁、SQLite-only 候选 DDL、Worker handler、真实 D1、Room instrumentation、真机和部署必须分别标记，不得混为一谈。


## 2026-11-29｜A+B 生命周期协议 V2 读取要求

继续 StarJump APP 6.00.50 动态分组时，必须读取最新 AI 接手卡所指向的 A+B 主设计、DEV1 报告、V2 统一 API 协议和最新实施记录，并重新核对候选分支 HEAD、DDL、Worker49 当前源码与测试。V1 DDL 是历史候选，不得误用；V2 DDL 也仅为隔离 SQLite 候选，未经用户明确批准不得执行真实 D1。

V2 协议要求 admin-scoped generation、append-only catalog/tombstone events、device/admin applied state、device/event ACK。必须覆盖 FREE grant 授权范围；所有影响 APP 可见 groups/nodes 的写路径都必须同业务 mutation 原子写入 generation event。不得把本地 SQLite 测试、GitHub Actions、mock-D1、真实 D1、Staging 和生产验证混为一谈。旧五固定槽与静态订阅方法不得恢复，历史本地数据不得覆盖/删除或自动认领。


## A+B V2 候选结构当前指针（2026-11-29）

动态分组 A+B 最新候选分支 HEAD、DDL/test/workflow blob 和本地 SQLite 证据，以最新 AI 接手卡与 `docs/backend/StarJump_APP动态分组A+B生命周期协议V2与Worker候选DDL_实施记录_2026-11-29.md` 为准。当前 V2 DDL 仅通过本地 SQLite in-memory 8 项测试；GitHub Actions 状态尚无证据，真实 D1 未执行。继续开发必须先覆盖 Worker49 所有 APP 可见目录 mutation paths，再接入 generation events、GET snapshot V2 与 ACK route。不得把候选 DDL 应用于真实 D1。



## 2026-11-29｜A+B Worker generation 首批接线与测试状态

- 候选分支最新 HEAD：`1139ccac97234a6c6ffeb52988261a280f2355d6`。本批 Worker group CRUD/source/member 路由已开始写入 admin-scoped generation events，CARD mapping candidate adapter 也加入同 batch event statements。
- 最新可核验 CI：Run `46218098813`，代码 HEAD `e2ea20758fb57f2b40e291714318a48205beba0e`，8 SQLite + 11 SQL plan + 17 adapter + 92 Worker integration 全部通过，Worker syntax PASS。注意其后只更新候选文档，没有再改代码。
- generation coverage 尚不完整：source enable/edit/approval/ownership、node_records sync/update/delete、node lifecycle delete、entitlement/free-grant revoke 等尚未接线。GET groups V2 snapshot 与 ACK route 尚未实现。
- 不得声称全目录 generation 已覆盖；不得部署依赖 V2 表的 Worker，除非真实 D1 已经按批准流程完成 schema migration。禁止未经明确批准执行真实 D1 DDL/DML、Staging 或生产部署。



## 2026-11-29｜A+B GET V2 / ACK 与来源事件接线最新状态

- 最新 AI 接手卡仍为 `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`；本轮独立会话必须读取：`docs/handoffs/sessions/2026-11-29-650-worker-source-events-groups-v2-ack.md`。
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`；候选分支最新 HEAD `007d68a23dc41ae012f22ac42ef1efd5c5f2fab8`。
- 最终 clean CI 代码 HEAD `ecf812851357f8fd1da22fee6c158caffb225158`；Actions Run `46219341575` success：8 SQLite + 11 CARD SQL plan + 17 CARD adapter + 104 Worker handler tests，Worker syntax PASS，共 140 项。
- 已候选接入 source visibility group events、commitTask group refresh event、node lifecycle per-node tombstone；已候选实现 GET groups schema_version=2 与 POST groups/ack。
- 不得声称逐节点 source-sync upsert/tombstone 已完整：commitTask 目前只有 group refresh，disableMissing 的 per-node tombstone 仍缺；entitlement/card/FREE grant visibility events 仍缺。
- APP DEV1 ZIP、APP V2 parser/Room atomic sync/WorkManager cleanup/ACK-after-commit 均未完成。真实 D1 未迁移，Worker 未部署，PR 未合并。
- 下一会话优先实现受控批量 per-node generation events，随后接 entitlement/card/FREE grant visibility events。生产边界与用户授权要求不变。


## 2026-11-29｜A+B Worker 逐节点事件最新指针

- 最新独立会话记录：`docs/handoffs/sessions/2026-11-29-650-worker-node-visibility-events-and-tombstone-restore.md`。
- 最新 AI 接手卡已更新；继续前必须同时读取该会话记录、A+B V2 协议、候选 Worker49 当前 HEAD 与 clean CI 证据。
- 候选分支 `feature/starjump-worker-dynamic-groups-ab`；代码验证 HEAD `59486a3bedad5df9d56f4f6071e1ed0c676aba4c`；Run `46222099456` success，143 项 SQLite/mock-D1/Node 自动化测试通过。
- Worker 候选现已覆盖 source sync per-node upsert/tombstone、source visibility transition、card activation/manual disable、entitlement rebind/expiry、CARD mapping replace 和 GET V2 tombstone supersession；仍需最后独立审计边缘 APP-visible mutation paths。
- APP 端 V2 parser/Room atomic snapshot/WorkManager cleanup/ACK-after-commit 未完成；APP DEV1 ZIP 本体待取得。
- V2 DDL 未在真实 D1 执行；Worker 未部署；Staging/生产未验证；PR 未合并。不得混淆候选 CI 与真实环境验证，未经用户明确授权不得执行 D1/Cloudflare/部署/合并操作。


## 2026-11-29｜A+B group source attach/detach coverage update

- 最新候选代码验证 HEAD：`b6d3839698a1c62bc0187282c348fd25a13291ba`。
- 最新 clean CI Run：`46222520668` success，共 145 项 SQLite/mock-D1/Node 自动化测试通过。
- group source attach/detach 已有 group-scoped node upsert/tombstone，与 app_group_sources mutation 同批；不得误删同 source 在其他 group 的节点。
- 最新会话记录：`docs/handoffs/sessions/2026-11-29-650-worker-node-visibility-events-and-tombstone-restore.md`（已追加本次补充）。继续前必须读取。
- 真实 D1/Cloudflare/部署/合并仍未执行；APP 客户端同步闭环仍未完成。


## 2026-11-29｜A+B snapshot completeness 与设备级 cleanup 规则

- 最新候选代码验证 HEAD：`8a8c76bf65fdb7b308ef7377ed0c5876d565811b`；Run `46222693351` success，145 项 SQLite/mock-D1/Node 自动化测试通过。
- GET V2 有 `snapshot_complete`；若卡密分组查询错误，APP 必须保留 last-known-good，不得将缺失组误判为删除。
- assigned member/card mapping/entitlement 的设备级权限变化不得使用全局 node tombstone；APP 在完整 snapshot 下做 per-admin snapshot diff，并仅对本设备远端映射执行 server_time + 86400 的本地待清理逻辑。手动节点、其他订阅来源、历史本地组禁止纳入。
- APP 端 snapshot diff / Room atomic snapshot / WorkManager cleanup 仍未实现；继续前读取最新独立会话记录。


## 2026-11-29｜Entitlement/card expiry 最新规则

- 最新候选代码验证 HEAD：`dd878150e66570bed90682accd8de113bb91cff2`；Run `46223417470` success，148 项自动化测试通过。
- Worker entitlement expiry predicate 必须同时检查 entitlement expiry、card status、manual_disabled、card expiry；卡密自身到期/禁用不能留下 APP 不可见但数据库仍 active 的 entitlement。
- FREE grant 永久保留，不随卡密到期自动撤销。
- 最新独立会话记录已追加该实现和证据；继续前必须读取。


## 2026-11-29｜FREE group 开关边界

- 当前 `free_group_enabled` 关闭只影响 legacy free-group 获取/resolve；既有 `app_free_grants` 永久保留，Worker 当前没有 revoke/delete 路由。
- 不得把开关关闭直接映射为全局 node tombstone；未来若要撤销既有 FREE 授权，必须先确认产品规则并实现设备级撤销语义。
- 该边界和代码引用已记录在最新独立会话归档。


## 2026-11-29｜A+B 候选协议文档最终指针

- 候选分支最新 HEAD：`ab9ec4bb43033e62e32874ebea953e615f695929`（文档提交）；已验证 Worker 代码 HEAD：`dd878150e66570bed90682accd8de113bb91cff2`。
- 协议文档 blob：`ca338693f39223ce5b6e50665870284ca4a83eae`。
- FREE grant permanence 与 `free_group_enabled` 的 legacy 获取开关边界已记录；不要把关闭开关解释为撤销已有 grant。
- Clean CI Run `46223417470` success，148 项自动化测试通过。




## 2026-11-29｜A+B Worker 149 项 CI 最新状态覆盖记录

当前动态分组 A+B Worker 候选最新指针见最新 AI 接手卡末尾。最新 clean CI Run `46223726077` success，共 149 项 SQLite/mock-D1/Node 自动化测试通过；这不代表真实 D1、Staging、Worker 部署或 APP 真机验证。APP DEV1 ZIP 本体仍缺，APP 端 V2 parser/Room/WorkManager/ACK-after-commit 尚未实现。继续前必须读取最新独立会话记录，不得回退到 6.00.47/6.00.48，不得执行真实 D1/部署/PR merge，除非用户明确授权。




## 2026-11-29｜A+B ACK fail-closed 与 150 项 CI 最新状态

最新候选分支 HEAD `d4c326656d1a0cbf2e75d26a696bb89bcbcf678f`，clean CI Run `46224076844` success，共 150 项 SQLite/mock-D1/Node 自动化测试。ACK 现要求设备 applied_generation 已达到 tombstone generation，否则 409 且不写 ACK；每管理员唯一 FREE group 创建/转换也有候选写入保护。仍未取得 APP DEV1 ZIP，APP V2 客户端闭环未实现；真实 D1、Staging、部署、生产和 PR merge 均未完成。后续必须读取最新独立会话记录，不得将 CI 误报为真实环境验证。

## 2026-11-29｜第 651 批最新独立会话记录指针

继续 CARD 分组关联历史时，必须读取：`docs/handoffs/sessions/2026-11-29-651-card-history-cursor-pagination.md`（main commit `6d75be97aa5677e1245dcdf5d26b8e743d5e8c60`）。本批候选代码 HEAD `84128886c435d705331407127da08e06d0214745`，Run `46231257218` success，224 项隔离 SQLite/mock-D1/Node 自动化测试通过，Worker syntax PASS。该记录覆盖旧的 CARD history 无 cursor 状态；真实 D1、Worker runtime、部署和 APP 真机仍未验证。


## 2026-11-29｜第 651 批后续修正指针（225 项验证）

覆盖上方较早的 224 项状态：最新候选代码验证 HEAD 为 `d02eea8a329ccad3a9d5a8304ef351848f867630`，Run `46231327017` success，225 项自动化测试通过、Worker syntax PASS。当前候选分支 HEAD `dbb11b70a70fa635356d0f2bd16cdef19a10d29a` 为后续文档提交。最新独立会话仍为 `docs/handoffs/sessions/2026-11-29-651-card-history-cursor-pagination.md`，补充核验 commit `3f1be6029aba793600d888a9d6168fe859d766a1`。超管可按原 owner scope 读取卡密转移前历史；VIP 仍不可跨 owner；超管审计先于历史读取。真实 D1/Worker runtime/部署仍未验证。


## 2026-11-29｜第 651 批最终状态覆盖（225 项 clean CI）

- 最新独立会话记录：`docs/handoffs/sessions/2026-11-29-651-card-history-cursor-pagination.md`，main commit `904609cb9c1cd327797df418ef19027766d830fd`。
- 当前候选分支 HEAD `0151c2cd2ec07c9ea036d0f14e0d80387d9f89be`；功能代码验证 HEAD `d02eea8a329ccad3a9d5a8304ef351848f867630`；最新文档 Run `46231719025` success，225 项自动化测试通过、Worker syntax PASS。超管可按原 owner scope 读取转移前 history，VIP 仍不可跨 owner；审计先于超管历史读取。


## 2026-11-29｜第 651 批最终协议校准指针

- 最新独立会话记录：`docs/handoffs/sessions/2026-11-29-651-card-history-cursor-pagination.md`，main commit `96e7b1ddca71e33ccd34de6c503c3483c70456de`。
- 候选分支最新 HEAD `03cbe981b07ca7f2867f1cb489144404012fe504` 为协议文档修正；功能代码验证 HEAD `d02eea8a329ccad3a9d5a8304ef351848f867630`，Run `46231327017` success，225 项通过。
- 超管历史读取审计先写入后查询，只能记录目标 admin/card、limit、cursor_present；owner-transfer route/service 尚未实现，trigger 不自动撤销 mapping。真实 D1/Worker runtime/部署未验证。


## 2026-11-29｜第 652 批最新独立会话指针

后续继续 APP FREE/CARD 动态分组读取时，必须读取 `docs/handoffs/sessions/2026-11-29-652-free-card-read-path-isolation.md`。候选代码 HEAD `dfe65887378e777049a3e040caa41530211703ad`，Run `46232372949` success，229 项通过。FREE 仅由 grant + free_group_enabled 开关授权，CARD entitlement 不隐式授予 FREE；CARD mapping read 会复核当前卡密状态。真实 D1、Worker runtime、部署、APP 真机未验证。


## 2026-11-29｜第 652 批最终文档 CI 复核

- 候选代码验证：Run `46232372949` success，HEAD `dfe65887378e777049a3e040caa41530211703ad`，229 项通过。
- 候选协议/adapter plan 文档提交：`1cd27010fec1871a851f0b1d1df9f2aafa92f927`；文档批次 Run `46232532482` success，同样 229 项通过，Worker syntax PASS。
- main 本批归档 commit：`871708f008be5e03be4bafd104545921ec72f6a8`。
- 本轮仍未操作真实 D1、Cloudflare Secrets/bindings、Worker 部署、Staging/生产或 PR merge。




## 2026-11-29｜动态分组 A+B 第654批最新会话指针

- 最新独立会话记录：`docs/handoffs/sessions/2026-11-29-654-app-group-delete-card-mode.md`（main commit `0b9e3552668ec0f326bea36f257972ee9f436ae0`）；每次继续必须先读取。
- 候选分支 `feature/starjump-worker-dynamic-groups-ab` HEAD：`c10f6cb915494958800ca64159f6a8690c956738`；Run `46234564286` success，235 项 GitHub runner SQLite/Node/mock-D1 tests 通过，Worker syntax PASS。
- 超管 group delete CARD mapping-history guard 与 CARD mode whitelist 已补齐；APP 本地 24h cleanup/Room/WorkManager/ACK 未实现，真实 D1/Worker deploy/生产未验证。
- 最新接手卡仍为 `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`；最新开发进度、A+B 实施记录均已更新。下一批优先 CARD owner-transfer 原子 service/API。




## 2026-11-29｜动态分组/CARD 第655批最新会话指针

- 最新独立会话记录：`docs/handoffs/sessions/2026-11-29-655-super-admin-card-owner-transfer-audit.md`（main commit `24dee004308392452da87500081326400dacf8cf`）；继续前必须读取。
- CARD owner-transfer 影响分析：`docs/backend/StarJump_CARD卡密归属转移影响分析与待确认规则_2026-11-29.md`（main commit `24320931fe1633f910aa8c8096901d3d70bd4c2c`）。
- 候选分支 HEAD `c10f6cb915494958800ca64159f6a8690c956738`，第654批 CI Run `46234564286` success，235 项通过。
- 当前无 super CARD owner-transfer route/service；已激活卡 entitlement 与 card owner 必须一致。转移已激活卡会影响设备 CARD 访问，FREE grant 又是独立 admin scope。用户未确认已激活/已使用卡密是否允许转移；确认前禁止实施 owner-transfer mutation。
- 最新 AI 接手卡已同步更新；本批为只读审计，无代码、DDL、真实 D1、部署或生产操作。




## 2026-11-29｜动态分组/CARD 第656批最新阻断指针

- 最新独立会话记录：docs/handoffs/sessions/2026-11-29-656-card-owner-transfer-policy-block.md（main commit 88562317043cee0a5f84373121f55f09955271f0）。
- 第655批业务阻断仍有效：用户未确认已激活/已使用卡密是否允许转移；已激活 entitlement 与 card owner 必须一致，FREE grant 独立 admin scope。
- 第656批曾短暂建立 owner-transfer 候选实现，随后因未获业务确认已全部撤回。当前候选分支无 owner-transfer route/service/DDL/migration/tests；只保留 BLOCKED/DRAFT ONLY 规格草案。
- 临时实现 Run 46236666899 的 258 项通过不可作为当前功能验收。撤回后 HEAD 8d968cdf4ca992ca27c0ebbacba5bd900a9e5c4f，Run 46236974945 success，235 项当前候选基线测试通过。
- 任何 AI 不得在用户明确确认前重新实施 owner mutation，不得部署/合并。




## 2026-11-29｜CARD owner-transfer 规则更新

- 用户已明确允许超级管理员转移已激活/已使用卡密；此前建议“已激活一律拒绝”已被用户选择覆盖。
- 但 entitlement/device continuity、CARD mapping 重新分配、FREE grant 是否保持旧 owner scope 尚未冻结。实施前必须读取影响分析并确认这些边界；不得仅改 card owner 导致 entitlement JOIN 失配。
- 详细记录：docs/backend/StarJump_CARD卡密归属转移影响分析与待确认规则_2026-11-29.md。


## 2026-11-29｜CARD owner-transfer 业务规则冻结（第657批）

- 最新独立记录：`docs/handoffs/sessions/2026-11-29-657-card-owner-transfer-policy-approved.md`（main commit `bdc54014aaad2331b9e7611fe92d019fd0eee974`）。
- 用户正式确认允许超级管理员转移已激活/已使用卡密。转移时全部相关 entitlement 同步更改 admin_user_id，保留 entitlement ID、device_id、starts_at、expires_at、purge_at、status；不得重置设备绑定/有效期。
- 仅撤销旧 owner + 目标 card 的 active CARD mappings，追加旧 owner scope append-only history/catalog events；新 owner 不自动继承旧 groups，需重新分配。共享组下其他卡密 mapping 不受影响。
- FREE grant 保留原 device_id + old_admin_id，不转移、不删除、不自动创建新 owner grant；历史激活事件/审计保留原 owner。
- 仅本人有效 super_admin session，拒绝 legacy ADMIN_TOKEN/acting-as；target 必须 active。owner/card/entitlement/mapping/history/catalog/idempotency/audit 必须同一原子 D1 batch，CAS 和幂等冲突 fail closed。
- 以上为已确认业务规则，不代表代码实现/真实 D1 migration/Worker 部署。候选分支实现必须先核对 schema triggers 和测试；不得未经单独授权触碰真实 D1、Secrets/bindings、部署、Staging/生产或 PR merge。
- 每次继续先读取第657批独立记录与最新候选分支实际 HEAD。


## 2026-11-29｜CARD owner-transfer 候选实施状态（第657批）

- 用户已正式确认 owner-transfer entitlement/device continuity、CARD mapping撤销和FREE grant保留规则；以第657批独立会话记录为准。
- 候选实现文件、migration、fixture、tests和Worker route详见 docs/handoffs/sessions/2026-11-29-657-card-owner-transfer-policy-approved.md（main commit 379baba379d356d3f13a17ea708e712ba09eacc9）。
- 当前为候选实现、CI待核验；不得声称代码测试通过、真实 D1/Worker runtime验证或已部署。
- 每次继续先重新核对 feature/starjump-worker-dynamic-groups-ab 的真实 HEAD、Actions run/job/log和候选 schema/trigger。
- 未经单独明确授权不得执行真实 D1 DDL/DML、Secrets/bindings、Worker部署、Staging/生产或PR merge。


### 第657批补充｜CARD owner-transfer 接口边界复核

- owner-transfer API 使用 Idempotency-Key header；候选 Worker CORS allow-headers 已放行该 header，并有 preflight regression。
- appGroupsForDevice 会独立 merge app_free_grants；旧 owner grant 保留规则与现有读取路径一致（受旧 owner free_group_enabled 和 FREE group enabled 控制）。
- owner-transfer 幂等请求表由独立候选 migration 创建；不预置在基础 fixture。迁移仅用于隔离 SQLite 验证，不得用于真实 D1。
- 独立记录最新补充 main commit：040cab8089210a811e15061afb71f289dfeecda5；候选最新已知提交：49671f9437c294e6212d2bc71b382a146a6fdcab；CI仍待核验。


### 第657批回滚备份

- owner-transfer实施前候选基线已保存在 backup/starjump-worker-dynamic-groups-ab-before-owner-transfer-2026-11-29，SHA 8d968cdf4ca992ca27c0ebbacba5bd900a9e5c4f。
- 不得将该备份分支直接合并；它仅用于差异对照和回滚参考。


### 第657批 owner-transfer 测试补充

- 已增加候选 migration幂等、actor-scoped幂等键、卡密禁用/过期/状态拒绝和batch失败fail-closed测试。
- 最新候选提交 c20c1f4203ff779297770c887fcce3583e577011；测试仍待CI核验，不能标记通过。


## 第658批最新状态｜CARD owner-transfer 候选 CI

- 最新会话记录：`docs/handoffs/sessions/2026-11-29-658-card-owner-transfer-ci-and-review.md`，main commit `ccd8a146e83ca289f145724e4e7aa516cad00b15`。
- 候选分支最新 route regex 修复提交：`c28f7d3d4f245eb867137c5b37756331dbb099b0`；Run `46244565003`（#217）成功，253 项自动化测试全部通过，Worker syntax PASS。
- 第657批旧记录中的“CI待核验”由第658批结果覆盖；前两次失败及修复详情以第658批会话记录为准。
- 候选分支与 main diverged（ahead 801 / behind 312），不得整体创建/合并到 main；临时 draft PR #3 已关闭且未合并。
- CI 仅为 GitHub Runner SQLite/Node/Worker integration，不代表真实 D1/Worker runtime/Staging/生产验证。候选 migration 不得执行到真实 D1；未经明确授权不得部署、修改 Secrets/bindings 或 merge。


### 第658批最新安全加固与 CI 状态

- 最新独立记录：`docs/handoffs/sessions/2026-11-29-658-card-owner-transfer-ci-and-review.md`，main commit `2d0c76d2bddf8a73c4e1c5d2019df8b761bc684e`。
- owner-transfer batch 增加 user_sessions 原子校验：本人 session、非 acting-as、未撤销/未过期，actor仍为 active super_admin。
- 最新 Run `46245168557`（#234）SUCCESS，255项自动化测试0失败，Worker syntax PASS。测试边界仅 GitHub Runner SQLite/Node/Worker integration。
- 历史 2026-11-28 starjump-staging schema snapshot 缺少候选 CARD mapping/history/catalog/owner-transfer request tables；候选 adapter 会 fail closed。禁止执行候选 migration，除非另有审批、备份与迁移方案。
- 候选分支相对 main ahead 821 / behind 316、128 files diverged；禁止整体合并。临时 PR #3 已关闭未合并。
- 下一步只读制作 schema gap/依赖顺序/rollback plan；不得擅自真实 D1 DDL/DML、部署、Secrets/bindings或merge。


### 第658批最终 read-back 校验

- 最新会话记录 main commit：`3028d711bcba33185e5b358d31861e0bb2132df6`。
- 最新候选分支相对 main ahead 821 / behind 320，128 files diverged；Run `46245168557` success，PR #3 closed且未合并。


### D1 schema 证据必读路径

进行任何 D1 schema、migration、Worker SQL、APP 卡密/分组任务前，必须读取：
- `docs/backend/StarJump_V2.5_starjump-staging_D1结构基准快照_2026-11-28.md`
- `docs/release/V2.5.0_RC1_Worker数据库表字段静态清单_2026-11-28.md`
- `docs/release/V2.5.0_RC1_Worker数据库表字段静态清单_2026-11-28.json`

这些是用户在2026-11-28提供的 starjump-staging schema-only 历史证据，不是当前实时/生产证明。快照不包含候选 app_card_group_mappings、history、catalog state/events、owner-transfer requests 表；不得执行候选 migration 或将其当作已存在 schema。需要新结构证据时按既定只读复核流程申请，不做DDL/DML。


### 第658批 schema gap 与候选迁移隔离

- 最新会话记录：docs/handoffs/sessions/2026-11-29-658-card-owner-transfer-ci-and-review.md，main commit 21e7fdeaf84d29a2d3128933c19b0b4e96ce7c4e。
- Schema gap/依赖/rollback文档：docs/backend/StarJump_CARD分组与owner-transfer_D1_schema-gap_依赖顺序_回滚方案_2026-11-29.md，main commit 07ebff408d40856348ea28ca078f5d1684dad2e1。
- 所有候选 SQL 必须位于 tools/database_migrations/candidate_migrations/，不得放入 tools/database_migrations/migrations/。后者由本地 runner 自动扫描，当前仅 CORE-MIG-001/NTF-001/NTF-002；runner.py 只支持临时SQLite，不是D1工具。
- CARD mapping 独立候选 migration 已创建，SQLite tests 执行该migration本身；A+B V2与owner-transfer候选migration也隔离。
- Run 46246190133（#256）SUCCESS，280项自动化测试PASS，Worker syntax PASS；PR #3 closed且未合并。真实D1 schema/Worker runtime/生产仍未验证。
