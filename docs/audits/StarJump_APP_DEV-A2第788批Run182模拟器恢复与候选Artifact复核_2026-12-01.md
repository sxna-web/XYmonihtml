# 星跃 APP DEV-A2 第788批｜Run #182模拟器恢复与候选Artifact复核

- 日期：2026-12-01
- 候选分支：feature/starjump-app-dev-a2-rebuild
- 候选HEAD：1cc96476ba89858bd6cce699b3ae1a905287c65c
- Run #182：46566085478；Job：142365263664；最终SUCCESS。

## 测试结果
- API30 google_atd x86_64模拟器上的Room instrumentation真实执行3项，0 failures / 0 errors / 0 skipped。
- JVM JUnit 106项全部通过；报告XML合计109项，0 failures / 0 errors / 0 skipped。
- Room用例：ownershipSnapshotReadsExplicitRemoteMarkerWithLocalGroupRow；deletingProfileGroupCascadesMapsButLeavesIndependentSyncAndOutboxRows；failedApplyRollsBackOwnershipMapAndH2ReceiptTogether。
- ADB server重启并重新握手后，模拟器设备识别恢复，Room instrumentation完成。
- 报告Artifact 15447669577，35,885 bytes，SHA-256 9a6ac97fbfe24ef8fac48f36c6965e0dfeddd3f587e4e2cc6087cb20724949cc。

## 候选工件
- 候选Artifact 15449071279，2,347,485 bytes，SHA-256 7d6bb37aaaecdf2031966110a9e12536a1ae70a2345f41358f7025ed3ceaf116。
- Source ZIP 2,444,517 bytes，SHA-256 abe34bcb2532507eb8c3686279da44f05b38303199c35f945e1535e2f0d07873。
- PATCH 233,231 bytes，SHA-256 09a82dd7c707762e2584081933486fe06233b0f90fa5845a3b2fcfb1283f86c9。
- SHA256SUMS与下载后的ZIP/PATCH实际文件核对一致。Artifact仅含源码ZIP、PATCH和校验文件，不是APK；本轮未构建APK。

## DeviceIdentity及构建门禁
- workflow已支持src/debug复制、暂存、归档，并在Release merged Manifest检查不得包含DeviceIdentityProbeService。
- 本轮source ZIP尚无debug探针Service；Release guard通过仅说明当前Release不含该组件，不能证明含探针时Release隔离已实测。
- DeviceIdentity现有6项JVM测试只是纯逻辑测试。真实主进程/:bg并发、UID/PID、后台进程终止重启、设备文件损坏fail-closed仍未测试。
- 下一批应增加测试专用目录和Preferences参数（生产默认值不变）、debug-only主进程与:bg Messenger探针、并发屏障、真实进程重启和损坏文件测试。所有测试用唯一临时目录，不触碰真实身份文件。

## 安全边界
- 未连接真实D1，未执行SQL/PRAGMA/DDL/DML；未读取Secrets；Worker/API未改未部署；候选分支未合并；未做真机/生产E2E。
- H1仍CANDIDATE / NOT FROZEN；Room业务apply/H2 ACK/H3 cleanup未实现；Backup restore策略A/B待用户决定。