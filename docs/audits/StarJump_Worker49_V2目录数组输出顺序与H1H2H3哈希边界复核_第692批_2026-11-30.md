# 第692批｜Worker49 V2目录数组输出顺序与H1/H2/H3哈希边界复核

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-692
- 性质：只读源码/协议审计与交接归档；未修改APP/Worker业务代码、测试、DDL/DML。
- main 起始 HEAD：`33402c1d1912aeefaba09a930ab5897121c9f18f`
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker候选 HEAD：`45fab8d9034f32651a862c93569e14db6b943c69`
- Worker.js blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`
- 最终既有CI复核：Run `46282341528` / #292，head与候选HEAD一致，SUCCESS。

## 1. 本批目标与边界

继续第691批明确的下一项：区分Worker SQL响应顺序、APP接收/Room展示顺序、H1/H2/H3摘要输入顺序；核验DEV-A2可读源码是否出现新证据；在缺少APP源码时不冻结双端canonicalization。

本批未获授权执行真实D1、Cloudflare、Staging/生产部署、Secrets修改或PR合并；均未执行。

## 2. 本次读取与当前版本核对

已读取并核对：
- `AGENTS.md`、`README.md`、功能基线、开发进度、工具可靠性总方案；
- 最新AI接手卡及A+B专用接手补充；
- 第691批报告与会话记录；
- A+B联合设计、DEV-A1/DEV-A2实施记录、V2统一API协议；
- 第683至686批ACK/hash审计报告与固定向量矩阵草案；
- Worker候选分支当前Worker.js、V2 GET、ACK handler及排序测试。

当前GitHub分支：
- main：`33402c1d1912aeefaba09a930ab5897121c9f18f`
- Worker候选：`45fab8d9034f32651a862c93569e14db6b943c69`
- APP候选分支：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`

APP候选分支树为376个tracked entries、未截断；未发现APP Kotlin源码目录，只有原始6.00.50 ZIP归档。main中的`app/versions/6.00.50/DEV-A2/`当前可读文件仍只有README；没有DEV-A2 ZIP/PATCH的可读字节。DEV-A2 README登记的大小和SHA-256属于待归档文件身份，不是本批下载、解压或复算所得。本批没有据此推断用户从未上传，也没有要求用户重复上传。

DEV-A2实施记录描述了Room v10、V2 parser、完整快照事务、generation ACK、WorkManager墓碑清理和ACK重试，但未提供H1/H2/H3实际canonical byte规则或Kotlin实现代码；这些描述不能替代源码证据。

## 3. Worker V2 GET响应顺序的源码事实

### 3.1 已明确稳定的顺序

1. 管理员ID集合通过去重后按字符串升序排列；`catalogs[]`按该管理员ID顺序生成。
2. 节点列表由共享`groupNodeList()`查询，使用`ORDER BY n.name ASC, n.id ASC LIMIT 2001`。名称相同的节点以稳定node ID打破平局；2001条哨兵和最多返回2000条的完整性门禁保持不变。
3. CARD provenance在组聚合后分别对`card_ids`、`entitlement_ids`执行排序。
4. Tombstone查询使用`ORDER BY e.admin_user_id, e.generation`。候选V2 DDL以`UNIQUE(admin_user_id,generation)`约束每管理员代次唯一，因此当前候选结构下无需再用event_id打破同一管理员同代并列。

### 3.2 分组数组不是统一全局排序

V2 GET先后读取并聚合不同类别：
- public/assigned：SQL按admin、mode优先级、sort、created_at、group ID排序；
- CARD：SQL按admin、sort、created_at、card ID、group ID、entitlement ID排序；
- FREE：按管理员逐个查询，SQL按sort、created_at、group ID排序。

`addGroup()`首次遇到某个(admin_user_id, group_id)时插入Map；后续来源只补充card/entitlement provenance。最终`[...groupMap.values()]`保留首次插入顺序；每个catalog通过filter取子集，没有在响应出口执行统一group comparator。

因此：
- 每条SQL查询内部有稳定排序键；
- 聚合后的groups数组顺序由查询类别及插入顺序共同决定；
- 这不等于一个显式、统一的跨mode全局排序契约。
- 第691批修复的是SQL平局稳定性，不应描述为已经冻结APP展示排序或H1数组canonicalization。

### 3.3 其他响应数组的排序注意点

- V2 GET的entitlement基础查询按`created_at DESC`排序，没有追加entitlement ID；若created_at并列，entitlements/expired_entitlements元数据顺序没有最终唯一键。
- FREE grant管理员集合有admin ID排序；active/expired/free admin ID集合经过去重排序。
- `server_time`由数据库当前时间动态生成，不是目录内容字段。
- `snapshot_complete`与`nodes_complete`属于完整性门禁；不完整响应不能作为可应用快照。
- HTTP envelope字段`ok`、错误信息、响应传输顺序不应未经协议定义就纳入内容摘要。

## 4. stableJson与H1/H2/H3的边界

Worker中的`stableJson()`仅递归排序对象键，并保持数组现有顺序；本批静态检查未发现V2 catalog GET或ACK handler调用该helper，也没有发现Worker对snapshot_hash/result_hash重算SHA-256。

当前ACK handler：
- 仅校验snapshot_hash/result_hash为64位小写hex；
- 将snapshot_hash保存到(device_id, admin_user_id)同步状态；
- 将result_hash保存到(device_id, event_id) ACK记录；
- 不从目录或本地清理结果重新计算摘要；
- event ACK使用INSERT OR IGNORE；相同hash和不同hash重放当前都不会覆盖首次值，handler返回的ack_count仍是本次请求数组长度，而不是逐event hash接受回执。

因此当前摘要是客户端提交的格式合规声明/记录，不是Worker已验证内容的证明。不能把64位hex格式校验称为摘要验真。

继续保持三种摘要语义分离：
- H1：单个管理员、单个generation的目录内容摘要；
- H2：APP已在Room事务中提交该管理员generation的应用回执。是否复用H1或另设域分离摘要，仍待双端源码与协议评审；
- H3：精确tombstone event的本地处理结果摘要，不得用当前整份目录H1替代。

## 5. 当前协议风险与建议（未冻结、未实施）

1. 不应对整个HTTP response直接hash；至少要排除动态server_time、HTTP envelope及无关管理员目录。
2. H1必须采用显式版本化字段白名单；是否包含generation、mode/locked/free、card_ids、entitlement_ids及节点属性，必须由APP实际实现与业务语义共同确认。
3. 若业务集合顺序不影响语义，canonicalizer应在摘要前按稳定复合键排序；但不能在DEV-A2源码不可读时擅自决定APP究竟按响应顺序、Room userOrder还是独立排序。
4. 建议后续评审统一响应排序候选：catalog按admin ID；group按admin scope内明确的mode priority、sort、created_at、group ID；node按name、node ID；provenance按ID；tombstone按admin、generation。此为评审建议，不是已批准实现。
5. entitlement metadata若被客户端纳入摘要，应补created_at并列时的ID tie-break；若不纳入摘要，也应明确它只作授权/状态元数据。
6. H1/H2/H3分别定义domain/version、UTF-8 canonical bytes、Unicode、数字、null/缺失/空值、数组顺序和重试持久化规则。
7. 在DEV-A2真实Kotlin实现可读、同event重试hash稳定性被证明前，不实施ACK异hash 409；否则可能误伤合法重试。
8. 保留第686批V01-V24矩阵；待算法冻结后再填canonical bytes与SHA-256黄金值，不伪造期望值。

## 6. 测试证据与未执行项

已复核既有GitHub Actions Run #292 / `46282341528`：
- head：`45fab8d9034f32651a862c93569e14db6b943c69`
- conclusion：SUCCESS
- 第691批报告记录：Worker syntax PASS、handler integration 150/150、新增隔离SQLite排序测试6/6，以及同workflow既有迁移/CARD/owner-transfer隔离测试通过。

本批没有重新触发或重跑该workflow；只是重新核验既有run元数据。也没有运行新Node测试、Android Gradle、Room instrumentation、APP真机、真实D1、Cloudflare Worker runtime、Staging或生产测试。

## 7. 修改、影响、回滚与安全边界

- 本批未修改Worker/APP业务代码、测试、DDL/DML、Secrets或bindings。
- 没有真实数据库副作用，无需数据回滚。
- 新增的审计/会话文档可通过revert相应文档commit回滚。
- 未merge、未部署、未连接真实D1。
- 不完整快照仍必须保留APP last-known-good；手动节点、其他订阅来源、历史本地组不得进入远端清理范围。

## 8. 下一批唯一优先任务

继续从仓库/可用工件中寻找DEV-A2源码的新增可核验证据；不得重复扫描已确认的旧位置或要求用户重复上传。若源码仍不可读：
1. 不修改APP/Worker哈希算法；
2. 继续完善Worker响应数组字段/顺序的只读契约清单与固定向量输入schema；
3. 将响应全局排序候选提交独立双端评审，不默认实施；
4. 待DEV-A2 Kotlin canonicalizer、Room排序/查询、ACK request/retry代码可读后，再冻结H1/H2/H3与异hash重放策略。

本批无需用户操作；也未请求任何生产权限。
