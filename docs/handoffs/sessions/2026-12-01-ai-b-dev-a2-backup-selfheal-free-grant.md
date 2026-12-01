# AI-B 会话记录｜2026-12-01 22:55–｜备份恢复自愈 + FREE 领取

> 分支 `ai/room-apply`；父提交 `e86998a`
> 规则依据：`docs/app/versions/6.00.50/APP_动态分组A+B_已确认产品规则与后续AI实施指引_2026-12-01.md` 第 5、6 节
> 用户拍板：备份恢复 **B 自愈**；FREE 领取 **A 激活弹窗**

## 1. 实施

### 1.1 备份恢复自愈（规则 B）

- `starjump/StarJumpSyncMetadataRecovery.kt`（纯规则）：仅当 `groupMappings == 0 && nodeMappings == 0` 且
  `syncStates + tombstones + outbox > 0` 时判定为“恢复/重置后的脏状态”。
- `StarJumpDynamicCatalogDao`：新增按设备计数与删除语句（映射/同步态/墓碑/outbox）。
- `StarJumpRoomCatalogSync.recoverRestoredProfile`：事务内二次判定后删除本设备同步元数据；在 commit 前调用。
- 不触碰代理、分组、规则、手动节点；不改 `BackupFragment`（备份 UI 不在 overlay）。

### 1.2 FREE 领取（规则 A）

- `StarJumpApi.freeGrant`：POST `/api/app/free-grant`，body `{code, device_id}`；按候选 Worker 契约解析
  `admin_user_id` / `admin_name` / `already_granted`；错误码透传（400 格式、403 `FREE_GROUP_DISABLED`、
  404 `ADMIN_SHARE_CODE_NOT_FOUND`、429 限流、503 不可用）。
- `ActivationActivity`：管理员弹窗新增「领取免费分组」按钮（同一编号输入框），成功后
  `ensurePeriodic` + `requestImmediate` 立即同步；重复领取提示“无需重复领取”。

## 2. 测试证据

- 本机桩编译 + JUnit4：**OK (78 tests)**（新增 recovery 4 项）。
- CI `DEV-A2 JVM Gate`：`ci-status-jvm` 结论见第 4 节。

## 3. 未完成 / 风险

- FREE 领取未与真实 Worker 联调；错误文案按候选 Worker 中文提示透传。
- 备份自愈只在同步入口执行；未改导入 UI，也未做真机恢复测试。
- 自愈会清空本设备墓碑/outbox：当前没有 ACK 发送器，可接受；ACK 上线前需重新评审该行为。
- 节点列表 UI（置顶/彩色圆点+文字/自动滚动/连接失败状态）仍未落地，需要 overlay `ConfigurationFragment`
  与 `layout_profile.xml`，并确定“连接中/测速中/已连接自动测速”的运行时状态来源（`UrlTest`/`BaseService` 钩子）。

## 4. CI 结果

- `ci-status-jvm` / `status/dev-a2-jvm-latest.txt`：**`99fd88d` → `jvm_tests=success`**（`2026-12-01T15:02:00Z`）。
  真实 KSP/Room 编译 + `testOssDebugUnitTest` + release Kotlin 编译通过。
- 本机桩编译 + JUnit4：**OK (78 tests)**。
- 仍不是 Room instrumentation、真机或真实 Worker 联调。

## 5. 回滚

- `git revert` 本批提交；无 schema 变更。自愈只删同步元数据，恢复旧行为不影响用户数据。
