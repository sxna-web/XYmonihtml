# StarJump APP 6.00.50 DEV-A2 重建归档目录

本目录用于登记DEV-A2重建候选及其构建工件。历史目标文件并未找回；旧历史SHA仅作识别线索，不代表当前重建产物。

## 当前重建状态（2026-11-30）

- DEV-A1恢复基线：Actions Run 46362492204 / Artifact 15351530659；内层源码SHA-256：aec684469db825c323fc90851b386a4c9530e24f3215e69996065c3cdc1d361c。
- DEV-A2 P1候选分支：feature/starjump-app-dev-a2-rebuild。
- P1候选提交：9c52444f684d58e3e4c685cffd0e4e5f67b423eb。
- P1构建Run：46374968606；主Artifact ID：15356875728。
- 外层Artifact ZIP SHA-256：4fd83d145a93cd8d924828f98549178e22806ae08c21b3b0c9c4ca47008a5374。
- 内层源码ZIP SHA-256：229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6。
- DEV-A1→DEV-A2 PATCH SHA-256：928500955634bdb31a4afb315a14b642b252abfd918345f4fdf0615e074c4c80。
- 第740批已核验：Room-only KSP/schema10 JSON校验、JUnit 12/12、Release Kotlin compile、PATCH apply round-trip、ZIP完整性、SHA256SUMS和Artifact上传成功。
- 第745批重新下载Artifact 15356875728，外层/内层ZIP与PATCH SHA均复核一致；内层源码ZIP含784个条目。
- 上述产物只代表DEV-A2 P1源码候选ZIP/PATCH，不是APK、不可作为安装包，也不代表完整DEV-A2。Room instrumentation、真机、APP↔Worker真实E2E和真实D1运行时仍未验证。

## 第745批源码审计发现

- ChainBean.proxies位于ProxyEntity Kryo BLOB；当前KryoConverters会吞掉KryoException并返回默认初始化对象，不能直接用当前getAll()+converter证明Chain扫描完整。
- selectedProxy有多个直接写入入口，尚无统一SelectionCoordinator。
- Room v10已有pending tombstone和ACK outbox实体，但缺少明确的多值pending reason/重试调度字段与canonical bytes持久化证据；事件主键为(deviceId,eventId)，候选Worker使用crypto.randomUUID生成event_id且候选DDL以event_id为全局主键；仍需双端测试验证。Worker ACK异hash重放问题独立存在。
- 未发现H3 cleanup/ACK replay Worker或H3业务调用链；StarJumpApi.kt没有Groups V2 GET/ACK方法。
- 详见：docs/audits/StarJump_APP_DEV-A2第745批P1源码H3依赖路径与Room字段缺口审计_2026-11-30.md。

## 尚未完成

- H1/H2/H3双端canonicalization与固定向量；
- 原子快照应用、last-known-good、generation/H2；
- Chain raw BLOB严格扫描、SelectionCoordinator、24小时墓碑清理/H3稳定摘要持久化、WorkManager与逐事件ACK；
- Groups V2/ACK APP API和token query transport双端迁移；
- FREE/CARD/expiry、手动节点保护与UI接入；
- Room instrumentation、真机与APP↔Worker真实端到端。

本目录候选不是发布APK。未完成上述验收前不得部署或发布。真实D1、Worker生产、Secrets和部署保持保护状态。


## 第747批多进程/Chain源码核验补充

- 已重新下载并校验P1 Artifact 15356875728；外层SHA 4fd83d145a93cd8d924828f98549178e22806ae08c21b3b0c9c4ca47008a5374、内层源码SHA 229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6一致。
- Manifest确认多个组件运行在: bg进程，QuickToggleShortcut在: bg直接写selectedProxy；DataStore选择存于PublicDatabase，H3实体位于独立SagerDatabase。进程内Mutex不足。
- schema10确认proxy_entities.chainBean为BLOB、type=8；ChainBean/AbstractBean完整格式与KryoConverter吞错缺陷详见第747批报告。
- 第747批报告：docs/audits/StarJump_APP_DEV-A2第747批多进程选择竞态Chain严格解码与Room10字段实证审计_2026-11-30.md。
- H3继续BLOCKED / NOT FROZEN；未修改业务代码或Room migration。


## 第750批H1/H2/H3冻结证据状态

- P1 StarJumpApi没有Groups V2/ACK调用；StarJumpCatalogV2仅是严格parser，没有canonicalizer/JCS/SHA生成。
- Room v10 hash字段只是预留，尚无H1/H2/H3业务调用链。
- Worker GET V2不生成snapshot_hash；ACK只校验64位hex，不重新计算摘要；H2同代异hash可覆盖，H3异hash可能静默忽略。
- H1/H2/H3固定向量13项全部pending，无golden bytes/SHA，无双端verified证据。
- 第750批报告：docs/audits/StarJump_APP_DEV-A2第750批H1H2H3双端冻结证据与P1实现缺口审计_2026-11-30.md。P2继续BLOCKED / NOT FROZEN。


## 第751批协议字段审计补充

- 发现H2协议正文“不生成独立SHA”与hash-vector schema要求H2 verified时填写expected_sha256存在内部矛盾。
- H3首次处理若精确remote mapping缺失，不应仅凭缺失新生成already_absent成功ACK；推荐blocked_by_mapping_conflict。
- P1 parser仍缺JS safe integer边界。
- 详见：docs/audits/StarJump_APP_DEV-A2第751批H1H2H3字段白名单评审与协议内部一致性审计_2026-11-30.md。H1/H2/H3仍BLOCKED / NOT FROZEN。


## 第752批协议决策落实

- H2定义为应用回执(device_id/admin_user_id/generation/H1 snapshot_hash)，不独立生成H2 SHA；行为向量迁至docs/protocols/app-groups-v2/receipt-vectors/。
- H3首次缺失精确remote mapping时blocked_by_mapping_conflict，不生成already_absent成功hash或ACK；已有terminal outbox仅原样重放。
- H2 receipt fixtures与H1/H3 hash fixtures已分离；所有新旧有效向量仍pending，未完成双端实现验证。
- 详见：docs/audits/StarJump_APP_DEV-A2第752批H2回执向量拆分与H3缺失映射FailClosed协议修订_2026-11-30.md。P2仍BLOCKED / NOT FROZEN。