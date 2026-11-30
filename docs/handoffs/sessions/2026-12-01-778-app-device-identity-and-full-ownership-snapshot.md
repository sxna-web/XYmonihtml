# 第778批会话记录｜统一设备身份与完整ownership只读快照

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-778
- APP候选HEAD：b9841d5e0c62cd2f2752d6e096db50671481fb03
- 最新Actions Run #171：46529808716，SUCCESS；Job 142240600980
- Worker候选HEAD：7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f

## 本批完成
1. 增加StarJumpDeviceIdentity：noBackupFilesDir AtomicFile + FileChannel.lock；SharedPreferences旧device_id只作迁移候选和镜像；ActivationActivity已接线。
2. 发现并撤回PublicDatabase KeyValuePair方案：自定义settings backup会导出全部KeyValuePair、导入会reset，可能跨设备复制/丢失device ID。最终选择不进入备份的noBackupFilesDir。
3. DAO ownership projection扩展为group/node maps + local group flags + local proxy groupId；单个@Transaction读取，避免反序列化ChainBean BLOB。
4. Store验证remote marker、非builtIn、proxy.groupId与remote group localGroupId匹配；返回完整OwnershipSnapshot。
5. PreparedSnapshot携带完整ownership rows；Preflight核对deviceId和keys；Coordinator要求完整snapshot并传递到PreparedSnapshot。
6. 新增6个device identity、4个ownership store和3个preflight测试（另有既有测试），当前源码注解计数预期106项，Run #171已实跑106/106 PASS。

## 关键提交
- DAO projections：1c99bf76b7d3e4099744c0ab506ab85dd10adede
- Ownership Store：18e46d66b12144ef689a135e55c59568bf6dacf2
- Identity provider最终文件锁版：67f78a9b998b458c246131d2598e327eda407aa0
- ActivationActivity接线：660a6c1e19fc9e1f0cb2bb7bf47f68e6383d231a
- PreparedSnapshot binding：4575e4613e1584155b06560e61ee7339e72cbae1
- Coordinator完整snapshot gate：63d3761d7359919c0a238ef891369c74f1978fb5
- 最终mkdir race修复/当前HEAD：b9841d5e0c62cd2f2752d6e096db50671481fb03

## CI
- Run #170 46529253200是PublicDatabase版本，因新push取消，不作PASS/FAIL证据。
- Run #171 46529808716针对最终HEAD SUCCESS；Room/KSP、JUnit、Release Kotlin compile、source/patch round-trip与Artifact upload均成功。
- 已下载核验JUnit XML与ZIP/PATCH Artifact：外层SHA 8066ef3699bb607013130b5a74d9ba39fe940ee042b675586b41bcda39dd0c63；内层源码SHA 3b398e47fd665401dfc47abb74bab5f0fee94d137311a23ae4d0698d4a34c756；PATCH SHA e746c1b023fec72d5c03ee2405fdb1524d508da66c58aafe08a9762ca90b3bcb。

## 未完成
- noBackupFilesDir跨进程文件锁和崩溃恢复的真实instrumentation测试；
- Room apply事务内ownership重读与PreparedSnapshot比较；
- H1 profile冻结、Room原子apply/H2 ACK、ACK响应核验；
- 旧profile backup恢复策略A/B决策；
- local-only absence、Chain raw BLOB scanner、SelectionCoordinator、H3 cleanup。

## 安全边界
无Room业务写入/H2 ACK/H3 cleanup；不连接真实D1、不执行SQL/PRAGMA/DDL/DML、不读Secrets、不部署、不merge/cherry-pick；不按name/URI认领ownership。
