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

## 第776批｜DEV-A2 ownership loader CI验证完成（2026-12-01）

- 当前APP候选分支：feature/starjump-app-dev-a2-rebuild。
- 当前HEAD：8708871cb6cd62d7da1f7b5a761d8e13a46c1fd1。
- Actions Run #157：46525538238；Job：142225476001；SUCCESS。
- JUnit：93 tests，0 failures / 0 errors / 0 skipped；其中StarJumpRemoteOwnershipStoreTest为7/7 PASS。
- Room schema/KSP、compileOssReleaseKotlin、source/patch round-trip、ZIP integrity与Artifact上传均SUCCESS。Build LibCore AAR因缓存命中SKIPPED。
- Candidate Artifact ID：15429302450；外层ZIP 2,336,273 bytes，SHA-256：54b3d52a0bcb3ce53cdf322c83b30bb7ed572e83333bb6fd55255b260deb0af8。
- 内层DEV-A2源码ZIP 2,436,978 bytes，SHA-256：74582567d38135d80031eb1fa6546f1167fd29334e9137443389b9da9889c170；805个条目。
- DEV-A1→DEV-A2 PATCH 205,075 bytes，SHA-256：fa3c9f35b8977de13c9c09cd96d008400b69b9c2686745e10fb470ed3bd64cb5。
- 测试报告Artifact ID：15429337311；下载后已解析全部JUnit XML并核对SHA256SUMS。
- 此Artifact是DEV-A2源码ZIP/PATCH，不是APK；没有执行真机安装、Room instrumentation、真实D1或APP↔Worker生产端到端验证。
- 第776批新增显式remote ownership只读DAO projection/store与Coordinator接线；无Entity/字段/索引/migration变化，Room schema保持v11。
- 下一阶段先完成Room原子应用影响分析、备份导入/恢复兼容策略、事务故障注入与回滚计划；未经独立审查不写Room业务数据。H1仍CANDIDATE / NOT FROZEN；H2 ACK/H3 cleanup未开始。


## 第777批｜Room原子应用与备份恢复设计（2026-12-01）

- 设计报告：docs/audits/StarJump_APP_DEV-A2第777批Room原子应用事务边界与备份恢复兼容设计_2026-12-01.md。
- 第776批ownership loader已通过Run #157；93项JUnit全部通过，Room/KSP、Release compile与source/patch round-trip成功。
- Room原子apply尚未实现。H1 profile仍CANDIDATE / NOT FROZEN；不得写Room业务数据/H2 ACK。
- 旧profile backup import会reset proxy tables并级联删除remote maps；恢复策略A/B待确认。禁止按name/URI重新认领。
- 下一步先实现统一device identity provider与完整只读ownership snapshot，保持不写Room业务数据。


## 第778批｜统一device identity与完整ownership snapshot（2026-12-01）

- APP候选HEAD：b9841d5e0c62cd2f2752d6e096db50671481fb03；Run #171 / 46529808716 SUCCESS，106项JUnit全部0失败。
- 新增noBackupFilesDir AtomicFile + FileChannel.lock device identity provider；ActivationActivity已接线，旧SharedPreferences仅作迁移候选/兼容镜像。
- DAO在单个@Transaction读取remote group/node maps及本地group marker、proxy groupId；Store严格校验marker与父子关系；PreparedSnapshot携带完整ownership rows。
- 新增13项测试源码；Run #171实际106项JUnit全部通过，0 failures/errors/skipped。
- PublicDatabase identity方案已撤回，避免settings backup导出/重置KeyValuePair导致deviceId跨设备复制或丢失。
- Room schema仍v11，无Entity/migration变化；没有Room业务写入/H2 ACK/H3 cleanup。
- 真实多进程文件锁/AtomicFile恢复仍需instrumentation验证；H1未冻结前不进入Room apply。


## 第779批｜H1冻结门槛复核（2026-12-01）

- H1-01..07 vectors均verified；APP Run #171 H1 tests 11/11；Worker Run #76 H1 tests 14/14。
- APP Coordinator/Preflight已串接Groups V2→Planner→H1，但没有生产Activity/WorkManager caller；没有Room apply/H2 ACK/H3调用者。
- H1 profile仍CANDIDATE / NOT FROZEN。H1向量通过不等于业务同步链路完成。
- H1 profile和implementation contract已补充当前证据，标明历史pending状态已被后续证据覆盖，但保留历史记录。


## 第780批｜H1职责与业务调用链审计（2026-12-01）

- 报告：docs/audits/StarJump_APP_DEV-A2第780批H1职责边界与真实同步业务调用链审计_2026-12-01.md。
- APP/Worker H1-01..07 golden vectors与候选CI通过；APP Coordinator无生产caller、Room apply/H2 ACK/H3 caller均未实现。
- 推荐APP生成H1、Worker存储opaque caller receipt；Worker canonicalizer仅用于独立互操作测试。该职责待项目负责人确认，H1仍NOT FROZEN。
- Room instrumentation、旧profile backup restore A/B决策仍阻塞；未写Room、未ACK、未cleanup。


## 第781批｜Room instrumentation测试基础（2026-12-01）

- 新增Android Room instrumentation测试源码：StarJumpRoomAtomicTransactionTest.kt。
- DEV-A2验证workflow加入AndroidJUnitRunner、Room Testing依赖、API35 x86_64 emulator与connectedOssDebugAndroidTest。
- Run #174 / 46534288281：JVM unit tests与Release Kotlin compile已通过；Room instrumentation仍运行中，尚未标记通过。
- 已验证旧profile import删除proxy_entities/proxy_groups会级联删除remote maps，但独立sync_state/pending/outbox可能残留；BackupFragment尚未修改，恢复策略待确认。
- 第781批报告：docs/audits/StarJump_APP_DEV-A2第781批RoomInstrumentation基础与备份级联风险实测_2026-12-01.md。


## 第781批 instrumentation验证补记（2026-12-01）

- Run #174 / 46534288281：JVM tests、Room schema/KSP、Release Kotlin compile通过；Room instrumentation因GitHub runner不支持默认`-accel off`软件仿真而未执行，emulator启动超时。不能视为Room测试通过。
- 已修正候选workflow：`ANDROID_I_WANT_MY_TCG: yes`，提交`9e8f01888a09d7576f2f55966b84dc0e6dda6409`。
- Run #175 / 46536867437：当前QUEUED，等待TCG模拟器验证。
- Run #174 Artifact 15435160569仅为测试报告，不是DEV-A2源码包或APK。源码/PATCH打包步骤因instrumentation失败跳过。


## 第782批｜Room instrumentation模拟器服务未就绪诊断（2026-12-01）

- 报告：`docs/audits/StarJump_APP_DEV-A2第782批RoomInstrumentation模拟器服务未就绪诊断与重试_2026-12-01.md`。
- 会话：`docs/handoffs/sessions/2026-12-01-782-room-emulator-framework-readiness.md`。
- Run #175 / 46536867437最终FAIL：106/106 JVM单元测试通过、Room schema/KSP与Release Kotlin compile通过；Android instrumentation在安装被测APK前失败，Android Framework package/activity服务未就绪，connected报告实际0 tests。不得视为Room测试通过。
- Run #175诊断Artifact 15434794565，28,721 bytes，SHA-256 `75494f8c258d586440eeb87ee7720c1c4f482376e655e34ad1fd51a4a54b8bd3`；仅测试报告，不是源码ZIP/PATCH/APK。
- 候选workflow修正提交：`d6ad2899716f22d7fb53a99200d83cbfaad8d783`；API 30、TCG轻量启动参数、120秒等待、package/activity服务就绪探测。
- Run #176 / 46541003828由该提交触发，归档时IN_PROGRESS；尚无最终结论。
- 本批未修改APP业务逻辑/Room schema/migration/Worker；未连接真实D1、未部署、未merge、未生成APK。


## 第783批｜Run178模拟器设备兼容性诊断与ATD重试（2026-12-01）

- Run178：46549262781，候选HEAD 31f443d30d034163e869ebb965f86a28ef245ec7，FAIL。
- JVM JUnit 106/106通过，Room schema/KSP和Release Kotlin compile通过。
- Room instrumentation未执行：Gradle报告Unknown API Level / No compatible devices connected；Connected XML的1条失败是设备选择器失败，不是Room断言。
- 诊断Artifact ID 15440119877，SHA-256 `f502c48dd448d14503886c73f5848f9b7c1a1ba8bf1017083e3822afa34ed2fa`。
- 候选workflow已改为google_atd、600秒启动超时、2048M RAM、512M heap；commit `eb51976f63d4076a97d39419f9dda1aa7f38572a`。
- Run179：46557431684，归档时IN_PROGRESS。等待真实Room用例结果。
- 本批未生成源码ZIP/PATCH或APK；不涉及真实D1/Worker/部署。
- 报告与会话见 `docs/audits/StarJump_APP_DEV-A2第783批Run178模拟器设备兼容性故障与ATD重试_2026-12-01.md` 与 `docs/handoffs/sessions/2026-12-01-783-run178-emulator-device-compatibility.md`。


## 第784批｜Room Android仪器测试全通过（2026-12-01）

- Run #179 / 46557431684：SUCCESS；候选HEAD `eb51976f63d4076a97d39419f9dda1aa7f38572a`。
- ATD API30 x86_64真实执行3项Room instrumentation：3/3完成，0失败、0跳过。
- JVM测试106/106通过；Room Schema/KSP与Release Kotlin compile通过。
- 测试报告Artifact 15445170625，SHA-256 `2af4aa71ed0faed627a1642e134c990575afb1496761910af850ff8a668fa9e7`。
- 候选Artifact 15443974538，SHA-256 `9cfe7e903d41fc72e284ab676216b4ab60975369e1803d123607f3a2b3c55508`；内含source ZIP和PATCH，均通过SHA校验。
- Source ZIP SHA-256 `b997d111d1be020b111bcb1caeb7c707eb7fd9768540015c3aa2eb301b5b846a`；PATCH SHA-256 `09a82dd7c707762e2584081933486fe06233b0f90fa5845a3b2fcfb1283f86c9`。
- Artifact不含APK，本批未构建APK。
- DeviceIdentity设备级跨进程/重启/损坏测试待做；Room业务apply/H2 ACK/H3 cleanup未实现；Backup restore策略A/B待用户决定；H1未冻结。
- 报告：`docs/audits/StarJump_APP_DEV-A2第784批RoomAndroid仪器测试全通过与候选包核验_2026-12-01.md`。
- 会话：`docs/handoffs/sessions/2026-12-01-784-room-instrumentation-pass.md`。


## 第785批｜DeviceIdentity多进程测试入口审查（2026-12-01）

- DeviceIdentity采用noBackupFilesDir、AtomicFile、fd.sync、OS文件锁及进程内同步；当前6项JVM测试不足以证明设备级持久化/跨进程行为。
- WorkManager默认进程为:bg，Manifest已有多个:bg组件；但当前直接调用getOrCreate的位置仅ActivationActivity（主进程），尚无已验证的:bg调用点。
- 下一步先评估src/debug-only探针的Manifest merger及目标APK UID/进程边界，再做真实主/bg并发和重启测试；Release Manifest不得加入测试组件。
- 详见`docs/audits/StarJump_APP_DEV-A2第785批DeviceIdentity多进程测试入口静态审查_2026-12-01.md`。


## 第786批｜DeviceIdentity测试探针构建链路审查（2026-12-01）

- 第785批后续审查发现：候选workflow当前只复制src/main、src/test、src/androidTest，未复制src/debug；候选source/PATCH的git add白名单也未包含src/debug。
- 因此debug-only探针当前不能仅靠新增文件进入实际CI构建。下一步必须先修workflow复制、暂存与归档，再添加debug Manifest/Service。
- Release merged Manifest尚无“不得包含探针”的自动断言；实施时必须补充。
- 后续设备测试必须用独立临时存储目录/Preferences，记录主/bg进程PID与目标UID；不得触碰已有真实device identity。
- 报告：docs/audits/StarJump_APP_DEV-A2第786批DeviceIdentity测试探针构建链路审查与实施门槛_2026-12-01.md。
- 会话：docs/handoffs/sessions/2026-12-01-786-device-identity-probe-build-chain-review.md。
- 本批只读审查，未修改代码或workflow，未运行测试、未生成新Artifact/APK。


### 第786批补充｜构建链路修正已提交，Run180待验证

- 候选workflow commit：`32d0e5cac13c27eff8dd6175b9fa2b3916eb47d3`。
- 已支持可选复制/暂存/归档 `app/src/debug`，并新增Release merged Manifest不得包含DeviceIdentityProbeService的检查。
- Workflow read-back已验证；Run180 / 46562259916（Job 142352421345）当前IN_PROGRESS，尚未完成，不能标记门禁通过。
- 本次没有加入探针源文件，没有新的instrumentation结果或APK。


## 第788批｜Run #182模拟器恢复与候选Artifact复核（2026-12-01）

- 候选HEAD：1cc96476ba89858bd6cce699b3ae1a905287c65c；Run #182 / 46566085478 SUCCESS。
- API30 google_atd x86_64 Room instrumentation 3/3通过；JVM JUnit 106/106通过；合计109项，0 failures/errors/skipped。
- 报告Artifact 15447669577；候选Artifact 15449071279。Source ZIP SHA-256 abe34bcb2532507eb8c3686279da44f05b38303199c35f945e1535e2f0d07873；PATCH SHA-256 09a82dd7c707762e2584081933486fe06233b0f90fa5845a3b2fcfb1283f86c9。
- Artifact仅含源码ZIP/PATCH，不是APK；本轮未构建APK。Release Manifest guard通过，但尚未将debug探针放入源码，因此含探针构建时的Release隔离仍待实测。
- DeviceIdentity真实跨进程并发、UID/PID、:bg进程重启、设备文件损坏fail-closed仍待Instrumentation；现有6项JVM测试只是纯逻辑测试。
- 第788批报告与会话见docs/audits/StarJump_APP_DEV-A2第788批Run182模拟器恢复与候选Artifact复核_2026-12-01.md及docs/handoffs/sessions/2026-12-01-788-run182-emulator-recovery-and-artifact-review.md。
- 第789批继续实施隔离存储参数与debug-only主进程/:bg Messenger探针及真实Instrumentation。Room业务apply/H2 ACK/H3 cleanup未实现；H1仍CANDIDATE / NOT FROZEN；备份恢复A/B待确认。


## 第789批｜DeviceIdentity隔离存储接口与Run185验证成功（2026-12-01）

- 候选HEAD：`b098e29e0ebcccdc7c28c50f96ffe1945b069ebb`；Run #185 / 46571675918：SUCCESS。
- Kotlin单元测试、Release Kotlin编译、Release Manifest检查、Room instrumentation、候选Source ZIP/PATCH构建及校验均通过；Room instrumentation首次尝试成功，备用模拟器重试未触发。
- Room schema 11 JSON生成并验证；Release merged Manifest不包含DeviceIdentityProbeService名称。但本轮尚无debug探针源码，因此“含探针时Release隔离”尚未实测。
- 候选Artifact 15451910102（2,347,402 bytes；外层SHA-256 c817dbdd4cda0e5ca10758e49b5f2be53f9e672c700ae90bbe8103f0466fe7aa）；报告Artifact 15451008427（33,578 bytes；外层SHA-256 61b26b0b13ada9956abbab695dc1b8d8fb2f7cb432233f5addf12fb5b14596c1）。均不是APK。
- DeviceIdentity隔离目录/Preferences参数已通过编译和现有测试，生产默认值未改变；真实跨进程并发、同UID不同PID、:bg真实进程重启及文件损坏fail-closed仍待设备Instrumentation。
- Run184模拟器故障与Run185成功分别归档，不能把Run184视为Room断言失败。
- 报告：`docs/audits/StarJump_APP_DEV-A2第789批隔离存储接口与Run185验证结果_2026-12-01.md`；会话：`docs/handoffs/sessions/2026-12-01-789-device-identity-isolated-storage-run185.md`。
- 下一步：实现debug-only双进程探针和Instrumentation；同时规划源码/迁移静态检查、JVM与模拟器测试的并行Job拆分和最终汇总门禁。


## 第790批｜DeviceIdentity隔离Instrumentation与Run186成功（2026-12-01）

- Run #186 / 46573648779 / Job 142393741859：SUCCESS；候选head `b9c98fa051e1d66ff32360444d22710917ddfd2d`。
- 新增三项隔离Instrumentation：跨调用持久化、legacy迁移、无效存储值fail-closed；使用唯一UUID临时目录与独立Preferences，不触碰真实身份文件。
- Kotlin单测、Release Kotlin编译、API30模拟器Android instrumentation、候选Source ZIP/PATCH构建和校验通过。Room instrumentation首次尝试成功，备用重试跳过。
- 报告Artifact 15452438524；候选Artifact 15452373790。两者均不是APK；外层摘要与链接见第790批审计报告。
- 真实主/:bg并发、UID/PID差异、后台进程真实重启和含双探针时Release隔离仍待验证。
- 报告：docs/audits/StarJump_APP_DEV-A2第790批DeviceIdentity隔离Instrumentation与Run186验证_2026-12-01.md；会话：docs/handoffs/sessions/2026-12-01-790-device-identity-isolated-instrumentation-run186.md。
- 第791批实施debug-only双进程Messenger探针与真实kill/restart测试，并拆分静态/JVM/单模拟器Jobs并行执行，最终候选打包必须依赖全部门禁。
