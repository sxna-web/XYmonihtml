# 第663批会话记录｜APP DEV-A1 基础清理与默认空分组

日期：2026-11-29
仓库：sxna-web/XYmonihtml
APP 唯一基线：6.00.50 DEV
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-DEV-A1

## 1. 本批开始时核查

- 已读取根目录 AGENTS.md、最新 AI 接手卡、功能基线、工具可靠性总方案、总进度、662 会话记录、A+B 联合基线、默认空分组正式规则和 DEV1 补丁报告。
- 当前 main HEAD 以 GitHub 查询为准：`87c8d4ca2f69ca5dd0f35a4fd8f6e2072028deb3`。
- 原始 6.00.50 ZIP 已从当前会话保留的只读导出目录恢复；SHA-256 与 main 锁定值一致：`1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`，2,355,724 bytes。
- DEV1 ZIP 本体仍缺失，未从报告重建或冒充 DEV1。

## 2. 用户要求与范围

继续 6.00.50 APP 动态分组 A+B。必须移除五固定槽与旧静态订阅 URL；无动态组时默认显示一个本地空分组；远端组出现后应自动显示（完整同步闭环留待下一阶段）；远端零节点组也必须可见；保留历史本地数据、手动节点、其他订阅来源和管理员隔离。

本批只实施 APP 端基础清理与默认空分组 UI/模型准备。未授权真实 D1、Worker 部署、Secrets、Staging/生产或 PR merge。

## 3. 实际操作与结果

从原始 ZIP 解包副本创建独立 DEV-A1，未修改原始 ZIP。

变更：
- 删除 `app/src/main/java/io/nekohasekai/sagernet/group/ReferenceSubscription.kt`。
- 更新 `ProxyGroup.kt`：新增 `starJumpRemote`；旧 `starJumpBuiltIn` 仅作历史记录保护，不再 URL/name 匹配。
- 更新 `SagerDatabase.kt`：Room v8→v9 additive migration，仅新增 `starJumpRemote` 列。
- 更新 `DataStore.kt`、`GroupFragment.kt`、`ConfigurationFragment.kt`：默认 ungrouped 空分组始终可恢复/显示；显式 remote 空组不因零节点隐藏。
- 更新 `AutoNodeStartup.kt`：移除五槽初始化和旧源刷新，保留本地默认组创建及现有测速流程。
- 更新 `RawUpdater.kt`、`GroupUpdater.kt`：StarJump 保留组不再走普通订阅 URL 刷新。
- 新增 `app/versions/6.00.50/dev-a1-tests/test_dynamic_group_empty_state_retirement.py`、DEV-A1 changelog/status 文件。

产物：
- `/mnt/data/StarJump-6.00.50-DynamicGroups-AB-DEV-A1-source.zip`，2,414,756 bytes，SHA-256 `a34056f93b8f41f56690093cdc874ab11c8144fa8141fb7823e5a6bbd507fb0c`，ZIP integrity PASS。
- `/mnt/data/StarJump-6.00.50-DynamicGroups-AB-DEV-A1.patch`，42,956 bytes，SHA-256 `3fac68ab361b4a02d56bad6ebcc83068159ce150665c25daa6c859748f136184`。在原始解包副本上 `git apply --check` 与 apply 均成功。

## 4. 测试证据

命令：`python3 -m unittest discover -s app/versions/6.00.50/dev-a1-tests -v`
结果：6/6 PASS。
- 固定槽位/静态 URL 关键词清除；
- 启动不再初始化或刷新固定槽；
- 默认空分组始终可恢复；
- GroupFragment/ConfigurationFragment 保留默认与远端空组；
- Room 8→9 additive migration 样例保留旧字段/数据；
- 远端组标记显式化，不依赖名称/URL。

未执行 Gradle/Kotlin 编译（ANDROID_HOME 为空、无 Gradle wrapper 缓存）、Room instrumentation、真机、Worker API、真实 D1、Staging/生产。

## 5. 风险与未完成

- groups V2 parser、全 token 聚合、完整快照、Room 原子同步、last-known-good、per-admin generation/tombstone、24h WorkManager cleanup、ACK-after-commit、自动同步触发均未实现。
- 远端组标记已预留，但当前没有服务端快照驱动它的客户端写入路径。
- DEV-A1 只是基础清理版本，不可称 A+B 已完成、不可安装或已签名。
- 本批没有真实数据库/Worker/部署影响。

## 6. 回滚

丢弃独立 DEV-A1 副本并从锁定的原始 6.00.50 ZIP 重新解包。不得覆盖原始 ZIP；不涉及线上数据回滚。

## 7. 下一批唯一优先任务

读取并逐字段核对候选 Worker 当前 GET `/api/app/groups?schema_version=2` 与 ACK 响应/请求的真实代码和协议文档；随后实现 APP V2 parser、所有有效 entitlement token 聚合、admin-scoped complete snapshot 校验与 Room 原子 upsert/diff，确保失败/不完整/回退保留 last-known-good。再接 24h WorkManager cleanup 与 commit 后 ACK。不得在本地/CI 测试通过前声称 APP 端到端完成。


## 8. 归档与文件备份补充

- 已尝试将 DEV-A1 ZIP 与 patch 备份到用户 Library，但 Library 返回 `library_storage_limit_exceeded`，两项均未保存成功；不能声称 Library 备份完成。
- 为避免留下不完整产物，曾尝试写入 GitHub 的压缩 patch 文本因长度传输不完整而立即删除；最终仓库中没有该 patch 文件。删除提交：`c2594f9f66caf2bd68266331c11b98a12d9149ef`。
- DEV-A1 ZIP 与完整 patch 当前仍在本轮工作容器，可通过本会话提供的文件链接交付；若需跨会话长期保存在 GitHub，需用户下载后上传到 `app/versions/6.00.50/DEV-A1/`，或待 Library 腾出空间后重新归档。
