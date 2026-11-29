# 第 664 批会话记录：APP DEV-A2 动态同步主链路

日期：2026-11-29

## 当前状态

- 用户已上传 DEV-A1 源码 ZIP 与补丁到 `app/versions/6.00.50/DEV-A1/`。
- 两个文件的 GitHub blob SHA 与本地 Git blob SHA 一致，字节级归档核验通过。
- 已创建 DEV-A2 归档目录：`app/versions/6.00.50/DEV-A2/`，README 已登记待上传文件名、大小和 SHA-256。
- DEV-A2 本地完整源码 ZIP 与 DEV-A1→DEV-A2 补丁已生成，ZIP 完整性、补丁应用和逐文件一致性检查通过；等待用户上传 GitHub。

## 本批主要实施

### APP
- 新增动态目录 V2 严格解析与校验，包含 `snapshot_complete`、每组 `nodes_complete`、管理员作用域、卡密/授权关联、FREE 唯一性、节点身份/URI。
- Room v10 新增远端分组/节点映射、管理员同步代次、待清理墓碑表；v9→v10 增量迁移，不清历史数据。
- 快照原子写入；提交后 ACK；ACK 幂等重试。
- WorkManager 周期同步、前台恢复同步、FREE 领取/卡密激活后同步。
- 墓碑延迟清理 24 小时；本地差异墓碑与服务端墓碑分开，资源恢复时按规则取消。
- FREE 领取 APP 调用 `POST /api/app/free-grant`。
- 主进程通过应用内非导出广播接收 `:bg` Worker 的提交通知。
- 本地空占位组仅在无远端分组时显示；远端组出现后隐藏空占位组，若占位组含手动节点则保留。
- 手动节点导入选择本地普通组，不写入远端管理组。
- 原五固定槽位和固定 URL 不恢复。

### Worker 候选分支
- 分支：`feature/starjump-worker-dynamic-groups-ab`
- HEAD：`f24eafe9b55768cb525569bfa42822fe56d565c5`
- 新增 `POST /api/app/free-grant`，按 device/admin 幂等领取 FREE 授权，关闭 FREE 时拒绝，分享码失败使用独立限流。
- 动态组节点查询使用 2001 条哨兵，最多返回 2000 条；截断时 `nodes_complete=false`，整份快照 `snapshot_complete=false`。
- GitHub Actions #270 / run `46257505312`：成功，140 项集成测试通过。
- Worker 候选代码未合并 main、未部署、未写真实 D1。

## 本地测试与产物

- DEV-A2 根目录 Python 测试：9 个 unittest 通过，所有脚本级静态/SQLite 断言通过。
- Kotlin 定向桩编译通过：协议、同步核心、API、Room 实体、调度器、Worker。
- ZIP：`/mnt/data/StarJump-6.00.50-DynamicGroups-AB-DEV-A2-source.zip`
  - 2,436,928 bytes
  - SHA-256 `a9ddd6e003005b7a178b90131d2c596ffebab080082518401cbee85cae8cdbff`
- Patch：`/mnt/data/StarJump-6.00.50-DynamicGroups-AB-DEV-A1-to-DEV-A2.patch`
  - 180,549 bytes
  - SHA-256 `ccb09d7e8e384bb782e5524975f8f21199ecc735075b0d6dd3db2d16c001042b`
- ZIP `unzip -t` PASS；patch 对 DEV-A1 基线 `git apply --check` PASS，应用后与 DEV-A2 工作树逐文件一致。
- 完整 Android Gradle 构建、Room 真机迁移、APK 安装/设备测试未完成。

## 下一步

1. 用户上传 DEV-A2 ZIP 与补丁到 `app/versions/6.00.50/DEV-A2/`。
2. 先核对两个文件的大小与 SHA-256，再更新归档记录。
3. 使用 DEV-A2 源码运行 Android GitHub Actions 构建，修复编译问题。
4. 后续做真机 Room 迁移/动态分组测试；真实 D1/Worker 部署与生产迁移仍须用户明确授权。

## 协作注意

- 用户主要通过 Android 手机操作，给简短、明确的 GitHub 上传路径与步骤。
- 用户特别要求会话异常退出后检查进度；下次继续先读 AGENTS、最新接手卡、进度日志和本批会话。
- 不把静态检查或桩编译说成完整 Android 构建；不把 Worker 候选分支测试说成生产验证。
- 不覆盖 DEV-A1、原始 6.00.50 ZIP 或历史数据。
