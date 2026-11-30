# 第741批会话｜DEV-A2 P1源码复核与P2协议候选归档

日期：2026-11-30  
对应报告：`docs/audits/StarJump_APP_DEV-A2第741批P1源码复核与P2摘要凭证传输协议候选_2026-11-30.md`  
仓库：`sxna-web/XYmonihtml`  
归档分支：`main`

## 1. 本批目标
承接第740批P1候选稳定基线，先核对P1源码本体与Worker49现有契约，再形成H1/H2/H3摘要与token query transport双端迁移候选；不提前改业务代码。

## 2. 实际操作
1. 重新读取AGENTS.md、最新AI接手卡、工具可靠性总方案、功能基线、开发进度和第740批会话记录。
2. 读取第686/693/694/698/699批hash/ACK审计、DEV-A2实施计划与README、hash vector schema/README、token transport第671/673批记录。
3. 读取并检查GitHub P1主Artifact下载后保存在当前会话工作目录的源码ZIP；提取StarJumpCatalogV2.kt、StarJumpApi.kt、StarJumpDynamicCatalogEntity.kt。
4. 读取Worker候选分支Worker.js的GET V2 response builder、GET groups V2、ACK handler及相关测试上下文。
5. 新增P2协议候选文档、协议索引、rejection cases、13个pending JSON输入向量；修订hash-vectors README。
6. 逐项read-back 13个向量；JSON.parse和pending/no-golden invariants通过。

## 3. 关键决策
- H1按单管理员/单generation定义；字段白名单与稳定身份排序，响应metadata/server_time/tombstones不进入H1。
- H2定义为H1 hash绑定device/admin/generation的canonical receipt，不另造第二个SHA；Worker snapshot_hash继续承载H1。
- H3使用精确event/resource/outcome摘要；提出三个候选outcome，但本地对象清理边界需第742批结合真实关系继续复核。
- 新token transport候选统一使用JSON body；新body路由不从query fallback；旧query兼容入口保留，退役需单独批准。
- Groups完整token-set、Links partial-token、ACK历史/过期token及FREE grant scope保持彼此独立。
- 13个fixture全部pending；没有expected bytes/hash，没有声称APP/Worker互操作通过。

## 4. 测试与证据
- 13/13 JSON fixture从GitHub main read-back成功并通过JSON.parse。
- 13/13 status=pending_cross_implementation，canonicalization_version=null，无expected canonical bytes/SHA字段。
- vector.schema.json成功JSON.parse；本批未运行JSON Schema Draft 2020-12 validator。
- 未运行Kotlin/Worker canonicalizer、Node/Worker integration、Android Gradle、Room instrumentation、真机、真实APP↔Worker E2E。
- 未连接D1、未执行SQL/PRAGMA/DDL/DML、未读取Secrets/bindings、未部署、未merge/cherry-pick。

## 5. 未完成/风险
- P2未冻结：P1没有canonicalizer、Groups API调用链、H3持久化/WorkManager重启证据。
- H3 group/node cleanup对本地ProxyGroup/ProxyEntity、手动/共享资源的删除边界需继续复核。
- JCS规则仍待APP与Worker独立实现和逐字节测试。
- body transport路由尚未实现，旧客户端兼容尚未测试。
- 不得生成golden SHA、启用异hash409或提前实施依赖P2的业务功能。

## 6. 回滚
本批只新增/更新文档和pending JSON fixtures；可逐项revert文档提交，不涉及业务数据回滚。

## 7. 下一批唯一任务
第742批先精确复核H3 group/node cleanup outcome与本地对象保留规则，再完善H1字段映射与pending向量；继续保持P2未冻结前不改业务代码、不动Worker/D1/生产。
