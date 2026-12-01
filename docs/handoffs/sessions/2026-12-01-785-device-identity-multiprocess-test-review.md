# 2026-12-01｜第785批会话记录：DeviceIdentity多进程测试入口静态审查

- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-785
- 对象：Run #179候选source ZIP，Artifact 15443974538；source SHA-256 `b997d111d1be020b111bcb1caeb7c707eb7fd9768540015c3aa2eb301b5b846a`。
- 候选HEAD：`eb51976f63d4076a97d39419f9dda1aa7f38572a`。

## 审查结果

- DeviceIdentity权威存储为noBackupFilesDir中的AtomicFile，写入后fd.sync；OS级FileChannel锁与进程内@Synchronized并用。
- 已存在无效ID fail-closed；旧SharedPreferences只作为迁移候选/镜像。
- 现有6项JVM测试只覆盖纯逻辑，不足以证明真实文件、进程重启或跨进程锁行为。
- SagerNet将WorkManager默认进程配置为应用:bg；Manifest已有多个:bg组件和Room MultiInstanceInvalidationService，SubscriptionUpdater.UpdateTask运行于现有WorkManager后台机制。
- 当前直接调用StarJumpDeviceIdentity.getOrCreate的生产调用点仅ActivationActivity.deviceId()（主进程）。尚无已验证的:bg生产调用者，因此“共享主/bg身份”尚未经过真实双进程调用验证。

## 测试设计

优先考虑仅src/debug声明的测试探针Service，使用现有:bg进程名，Release Manifest不增加测试组件。通过Instrumentation绑定/调用探针与主进程同步并发获取ID，验证唯一持久化结果。另测试重复调用、主进程和:bg进程重启、无效/截断文件fail-closed、legacy迁移优先级、存储不可用。

必须先检查sourceSets、manifest merger与测试APK/目标APK进程及UID边界，确保探针确实执行目标应用代码并访问目标应用noBackupFilesDir。不可将同进程测试冒充跨进程测试。

## 未做事项与边界

- 本批仅静态审查和设计；未改源码、未新增测试探针、未运行新测试。
- Room instrumentation仍为第784批确认的3/3通过；Room业务apply/H2 ACK/H3 cleanup未实现。
- 未连接真实D1、未执行SQL/PRAGMA/DDL/DML；Worker/API未改/未部署；未读取Secrets；未合并候选分支。
