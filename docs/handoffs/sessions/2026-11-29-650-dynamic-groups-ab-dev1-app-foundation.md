# 会话记录｜6.00.50 动态分组 A+B DEV1 APP 基础补丁

- 日期：2026-11-29
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-DEV1
- 仓库：sxna-web/XYmonihtml
- 主文档分支：main
- 本地 DEV1 源码包尚未上传 GitHub；本记录不表示代码已合并或已发布。

## 用户决定
- 用户明确不再采用以前五个固定槽位/静态订阅方式。
- 用户要求将 A+B 合并推进：APP 动态分组/节点映射 + Worker generation/tombstone/24h cleanup/ACK。

## 源码恢复
- 通过只读 GitHub Actions source export workflow 导出锁定的 6.00.50 源码。
- 原始源码 SHA-256：`1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`，与锁定基线一致。
- 新增只读导出 workflow：`.github/workflows/starjump-app-650-source-export.yml`。
- Source export workflow Run：`46212979223`，结论 success；Artifact ID `15290357908`。

## DEV1 APP 端实际修改
- 删除 `ReferenceSubscription.kt`，不再有五个固定槽的创建和静态 URL helper。
- `AutoNodeStartup` 不再创建固定槽或下载 APK 静态订阅，只测试当前已保存节点。
- `RawUpdater` 拒绝 StarJump-managed groups；普通用户订阅仍保持原路径。
- 移除 `星跃节点 01` 默认选中和空组强制显示；历史数据不删除。
- `ProxyGroup` 新增 `starJumpRemote` 与 `isStarJumpManagedGroup()`；保留 `starJumpBuiltIn` 只用于识别/保护历史旧组。
- 新增 Room version 9 与 8→9 additive migration，建立 remote groups/nodes mapping、sync state、tombstones。
- 新增 `StarJumpApi.groups()` 与 `acknowledgeGroups()`；旧 Worker groups response 缺 schema_version/catalogs/tombstones 时会被拒绝，不会误当作完整同步。

## 实际测试
- 18/18 Python regression scripts PASS。
- SQLite 合成 migration 6→7→8→9、7→8→9、8→9 PASS；既有 groups/nodes/rules 样例数据保留。
- DEV1 ZIP integrity PASS；无 local.properties、.git、keystore、.p12。
- 本地没有 Android SDK，Gradle wrapper 依赖下载受 DNS 限制；Kotlin/Room KSP 编译未执行。

## 交付
- 本地文件：`/mnt/data/StarJump-6.00.50-DynamicGroups-AB-DEV1-source.zip`
- ZIP size：2,389,676 bytes
- SHA-256：`e486a034ff8b618302b361d81595249e61b4cdd662a8a500d1626afbad81d32c`
- 尚未上传 GitHub；原始 ZIP 未覆盖。

## 未完成
- APP snapshot parser、完整 Room 原子 upsert、WorkManager 24h cleanup、ACK-after-commit。
- Worker generation/tombstone/ACK handler 与 D1 migration。
- Kotlin 编译、Room instrumentation、真机、真实 Worker/D1/Staging。
- APK 未签名，不可安装交付。

## 安全边界
- 未执行 D1 DDL/DML；未改 Secrets/Cloudflare；未部署；PR #2 未合并；签名密钥继续暂缓。
