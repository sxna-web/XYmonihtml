# 星跃 APP DEV-A2 第785批｜DeviceIdentity多进程测试入口静态审查与测试方案

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-785
- 审查对象：Run #179候选源码Artifact 15443974538中的DEV-A2 source ZIP
- 候选HEAD：`eb51976f63d4076a97d39419f9dda1aa7f38572a`
- 本批类型：源码静态审查与测试设计；未改业务代码、未新增测试组件。

## 1. 审查证据

已从Run #179候选Artifact下载并解压source ZIP（SHA-256 `b997d111d1be020b111bcb1caeb7c707eb7fd9768540015c3aa2eb301b5b846a`）。

DeviceIdentity实现：
- `app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpDeviceIdentity.kt`
- 使用`applicationContext.noBackupFilesDir`作为权威存储位置。
- 使用`AtomicFile`写入，写后`fd.sync()`。
- 使用`RandomAccessFile(...).channel.lock()`进行OS级文件锁，并有进程内`@Synchronized`。
- 旧SharedPreferences仅作为迁移候选/兼容镜像；已存在文件优先。
- 已存在但格式错误的数据触发`DEVICE_IDENTITY_STORE_INVALID`，不静默生成新ID。
- 当前JVM测试6项，验证legacy选择、已存ID优先、无效候选拒绝、存储失败不换ID等纯逻辑；不能证明真实文件系统/进程行为。

现有进程模型：
- `SagerNet.kt`通过`JavaUtil.getProcessName()`识别主进程与`:bg`进程。
- SagerNet将WorkManager默认进程设为应用的`:bg`进程。
- Manifest中已有多个`:bg`组件：QuickToggleShortcut、QuickEnableShortcut、QuickDisableShortcut、ProxyService、VpnService、TileService、BootReceiver及Room MultiInstanceInvalidationService。
- `SubscriptionUpdater.UpdateTask`是现有WorkManager后台Worker。
- 当前全仓源码直接调用`StarJumpDeviceIdentity.getOrCreate()`的位置仅在`ActivationActivity.deviceId()`（主进程Activity）；尚未发现实际后台业务调用点。类注释描述“主进程与:bg共享”，但跨进程共享仍属于待验证设计目标，而非已证实运行事实。

## 2. 建议的设备级测试方案

为避免无必要地更改正式Manifest，优先评估仅在`src/debug`构建变体声明的测试探针Service，使用现有`:bg`进程名；Release/正式Manifest不得增加该组件。

建议覆盖：
1. 同一安装内多次调用稳定性：多次获取ID完全一致。
2. 进程重启持久性：杀掉/重启主进程后读取同一ID；再重启:bg进程读取同一ID。
3. 损坏文件fail-closed：写入无效/截断内容后调用必须返回明确存储无效错误，不得生成替代ID。
4. 文件缺失迁移：有效legacy SharedPreferences仅在权威文件缺失时迁移一次；权威文件存在时legacy不能覆盖。
5. 跨进程竞争：主进程与:bg测试探针同时调用，最终持久化唯一ID，所有调用者返回同一值；通过Barrier/Latch确保并发重叠，而不是顺序调用伪装并发。
6. 存储不可用：在可控的测试隔离目录或故障注入边界中确认失败关闭；不得破坏真实用户数据。

实现限制：
- 不要在Release Manifest增加测试专用Activity/Service/Provider。
- 不要清理或改写用户真实数据目录；每个instrumentation用例使用独立测试目录/测试包隔离或可恢复的专用文件名。
- 不得将JVM测试、同进程并发或仅仅启动:bg进程误报为真正跨进程验证。
- 进程重启与损坏测试必须核验存储文件内容及错误码/异常类型。

## 3. 下一步

先检查Gradle sourceSets、Manifest合并方式和测试APK/目标APK之间的进程/UID边界，再决定debug-only测试探针如何安全访问目标应用的noBackupFilesDir与DeviceIdentity。若无法建立可信的跨进程探针，应先做主进程文件持久化/损坏测试，并明确把跨进程项保持BLOCKED，而不是降低验收标准。
