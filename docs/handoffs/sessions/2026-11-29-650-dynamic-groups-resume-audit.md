# 会话归档｜StarJump 6.00.50 动态分组 A+B 续接核验

- 日期：2026-11-29
- 批次：6.00.50-DYNAMIC-GROUPS-AB-RESUME-AUDIT
- 仓库：`sxna-web/XYmonihtml`
- 本次性质：只读恢复、分支/CI核验、阻塞确认；未修改 APP/Worker 业务源码，未操作真实环境。

## 1. 用户本轮指令与必须保留的决策

用户本轮仅要求“继续”。继续沿用 A+B 联合方案：
- 不恢复旧五固定槽位或 APK 固定静态订阅 URL/Paste.gg 订阅机制。
- 历史本地组、节点、规则不覆盖、不擅自删除，也不自动认领为新远端组。
- A(APP) 与 B(Worker) 共用稳定身份、管理员 scope、generation、tombstone、24 小时清理和 ACK 契约。
- 多管理员隔离；每管理员唯一 FREE 组；CARD 组按管理员/卡密/服务端组身份区分；同名不同来源不合并。
- 手动节点和其他订阅来源必须保护；不完整快照或同步失败保留 last-known-good。
- 未经明确授权不执行真实 D1 DDL/DML、Cloudflare Secrets/bindings 修改、Staging/生产部署或 PR merge。
- 用户之前明确签名密钥先跳过，本批不生成、不配置密钥。

## 2. 本次实际读取与核验

已读取/复核：
- 根目录 `AGENTS.md`（main blob `a0ca7347c26004f8f908b097a3cf1f6265c8d1e1`）。
- 最新主接手卡 `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`。
- A+B 接手补充 `docs/handoffs/StarJump_V2.5_接手补充_6.00.50动态分组AB_2026-11-29.md`。
- 工具可靠性与连续性总方案（blob `bc574c337386910bd6b160aa89fc429768cd95af`）。
- 功能基线、开发进度记录相关最新段。
- A+B 主设计 `docs/app/versions/6.00.50/APP_动态分组与服务端生命周期A+B联合实施设计_V1_2026-11-29.md`。
- APP DEV1 静态验收报告 `docs/app/versions/6.00.50/APP_动态分组A+B_DEV1_源码补丁与静态验收记录_2026-11-29.md`。
- Worker V2 实施记录 `docs/backend/StarJump_APP动态分组A+B生命周期协议V2与Worker候选DDL_实施记录_2026-11-29.md`。
- 最近 Worker 可见性审计会话 `docs/handoffs/sessions/2026-11-29-650-worker-final-visibility-audit-and-149-ci.md`。
- APP 源码目录和候选分支实际 GitHub 状态。

## 3. 当前 GitHub 事实（本次重新读取）

### APP 源码
- 唯一 APP 基线仍为 6.00.50 DEV；6.00.47/6.00.48 只读历史。
- main 中 `app/versions/6.00.50/` 当前只有 README 与原始 `StarJump-6.00.50-source.zip`。
- 原始 ZIP Git blob SHA：`176f88023962f27c759157f456cb85e0b295b563`；大小 2,355,724 bytes；原始交付 SHA-256 `1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`。
- DEV1 报告所述 `StarJump-6.00.50-DynamicGroups-AB-DEV1-source.zip`（2,389,676 bytes，SHA-256 `e486a034ff8b618302b361d81595249e61b4cdd662a8a500d1626afbad81d32c`）未出现在 GitHub 目标目录；本次 Library 精确检索也未找到 ZIP 本体。
- 因当前 GitHub 文本读取接口不支持 ZIP 二进制内容，本批未取得 DEV1 字节、未重跑报告中的 18/18 Python 测试，也未修改/重造 ZIP。不能从报告推断当前本地源码状态。

### Worker 候选
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`。
- 本次重新读取到的分支最新 HEAD：`55fe3425f21bf291af0a6b71f7511dcaefbb6d1a`。
- 相对上一接手记录的 `d4c326656d1a0cbf2e75d26a696bb89bcbcf678f`，候选分支新增 FREE group uniqueness guard/测试相关提交；最新 commit message 为 `test(worker): cover super-admin FREE group uniqueness for target administrators`。
- 最新 Actions Run：`46224288328`，branch push，head SHA 与最新分支 HEAD 一致，结论 success。job `sqlite-only-schema` 中 SQLite schema、Worker bulk catalog SQL、Protocol66 CARD SQL plan、CARD D1 adapter tests、Worker syntax check、Batch49 Worker handler integration 等步骤均 success。
- PR #2 当前仍 Draft/Open/Unmerged；其 head 与动态分组候选分支不同，不能把候选分支视为已合并 main。
- 最新 Worker CI 仍是 GitHub runner SQLite/mock-D1/Node 自动化验证，不是真实 Cloudflare D1、Worker runtime、Staging、APP 真机或生产验证。V2 DDL 未执行，Worker 未部署。

## 4. 当前可确认完成与未完成

已确认：
- A+B V2 Worker 候选已有 admin-scoped generation/event、GET groups schema v2、tombstone、ACK fail-closed、FREE group 唯一性等候选实现和自动化测试。
- 最新分支 CI 成功；本批没有重新运行测试，只核验 Actions 运行记录。
- 6.00.50 原始 ZIP 仍在 main，DEV1 ZIP 本体不在 GitHub 目标目录或当前 Library 搜索结果中。

未完成/受阻：
1. APP DEV1 源码包字节不可用；APP 端 V2 parser、Room 原子快照、last-known-good、管理员 scope snapshot diff、远端映射保护、WorkManager 24h cleanup、ACK-after-commit 尚不能在本批继续实施。
2. APP Kotlin/Gradle 编译、Room instrumentation、真机升级/离线恢复/手动节点保护未验证。
3. Worker V2 DDL 未在真实 D1 执行；Worker 未部署；Staging/生产未验证。
4. PR #2 Draft/Open/Unmerged；动态分组候选分支未合并。
5. APK 签名密钥按用户决定继续暂停；不生成、不配置 Secrets。

## 5. 本批操作与测试

- 成功读取 GitHub main/候选分支文件、目录、branch HEAD、PR #2 和 Actions Run 状态。
- 成功确认 DEV1 ZIP 缺失；Library 精确检索未返回该 ZIP。
- 未修改 Kotlin/Java/Gradle/Worker 业务代码、D1 SQL、Secrets、Cloudflare 配置。
- 未执行 Python/SQLite/Gradle/Android/Worker 测试；仅核验已有 GitHub Actions 结果。
- 未执行 D1 DDL/DML；未部署；未合并 PR；未生成或配置签名密钥。
- 曾尝试经公开 GitHub 下载原始 ZIP，但当前下载路径受工具读取限制，未取得文件字节；未对原 ZIP 做任何写入。

## 6. 下一步唯一优先任务

请用户将 DEV1 源码包 `StarJump-6.00.50-DynamicGroups-AB-DEV1-source.zip` 上传到本对话，或上传到仓库 `app/versions/6.00.50/`。收到后先核验 SHA-256、ZIP 完整性、目录结构和 Room v9 migration，再开始 APP V2 parser + Room 原子 snapshot + last-known-good + snapshot diff + 24h cleanup + ACK-after-commit。不得回退修改 6.00.47/6.00.48，不得从报告猜测重造 DEV1。

APP 源码等待期间，可继续做 Worker 候选分支边缘负面审计，但不得把该审计替代 APP 端集成验收。

## 7. 回滚/安全边界

本批无业务代码或数据库改动，无需数据回滚。仅本会话归档和进度索引属于文档变更。所有真实 D1、Cloudflare、Staging/生产部署、Secrets/bindings 与 PR merge 继续要求用户明确授权。



## 2026-11-29｜VIP 卡密驱动动态分组规则补充

- 用户明确补充：后续 CARD 动态分组按 VIP 管理员的卡密配置与关联关系分配，不按 APP 用户 ID 单独决定卡密分组。
- 已更新主设计 `docs/app/versions/6.00.50/APP_动态分组与服务端生命周期A+B联合实施设计_V1_2026-11-29.md`：新增 3.3，冻结管理员归属、卡密 entitlement 驱动可见性、FREE/CARD 分离、管理员隔离、卡密敏感信息保护、关联历史审计及实时 generation/event 规则。
- 已更新候选分支协议 `docs/backend/StarJump_APP动态分组A+B统一API与生命周期协议_V2_2026-11-29.md`：新增 2.1 CARD catalogs 授权语义。候选分支 commit：`83c66d8f096dfb036da9d3620824d77d0cc7fc9f`。
- 明确保留既有规则：卡密激活后归属发行管理员；VIP 到期不自动改变卡密归属；超级管理员可按权限调整；卡密失效不撤销独立 FREE grant；VIP 管理员只管理自己名下卡密，超管可全局查看/管理；卡密原文不得进入公开 URL/分享链接/日志，分享链接使用独立随机令牌。
- **仍待用户确认的唯一业务基数项**：一张卡密能否关联多个 CARD 分组，以及一个 CARD 分组能否关联多张卡密。不得擅自按一对一实现。
- 本轮仅更新设计/协议文档，未修改 Worker/APP 业务代码、数据库、Secrets 或 Cloudflare；未执行 D1、未部署、未合并 PR、未运行新测试。真实实现仍待 DEV1 ZIP 源码可用后接续。
