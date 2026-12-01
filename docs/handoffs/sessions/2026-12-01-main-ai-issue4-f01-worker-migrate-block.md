# 2026-12-01｜主 AI 复核 Issue #4 F01 与 DEV-A2 Run #193 失败归因

## 身份与基线
- 执行者：主 AI。
- 仓库：`sxna-web/XYmonihtml`。
- 本批 main 基线：`d4b026575501e3de12bc2b56e235dda713875001`。
- Worker 修复分支：`main-ai/worker-migrate-fail-closed-20261201`。
- 本批最新 PR head：`7aa5f5c7eaa9ed777891e69d2db708cbbedcdd7a`。
- 辅助审计交付：PR #6（Draft，文档审计），Issue #4 保持 Open。

## 一、PR #6 / F01–F15 主 AI 复核
- 已读取 PR #6 的完整审计报告、修复清单和辅助会话记录。
- PR #6 仅新增审计/交接文档，没有 Worker、D1 migration、APP 或 Actions 业务代码修改；其引用的 Worker Run #76 / Lifecycle Run #328 属于候选分支 CI，不是 main 或真实 D1 验收。
- F01 在 main Worker 源码中得到直接确认：旧 `POST /api/super/migrate` 可由 legacy `ADMIN_TOKEN` 进入，并逐条执行 DDL；错误可能被忽略，schema-status 只检查表名。
- F02/F03 在 main 源码中可复核：VIP activation 未处理 `vipStatus().unavailable`；注册与超管创建普通用户后吞掉 `grantTrial` 失败，却仍返回 7 天体验信息。
- F04 的批次外读取/按旧 until 计算续期风险与源码一致，需单独做并发原子性设计和测试。
- F05 的 VIP 卡密列表 SQL 返回明文 code；是否完全隐藏需结合运营分发/重新查看需求设计，不能简单移除全部可见能力。
- F06 成立：schema-status 只核对 18 个表名，不检查列、索引、FK、trigger。
- F07 只能表述为“2026-11-28 历史 staging 快照缺三个字段；当前 live staging schema 未知”。本批未连接任何 D1，也未获 staging 只读访问授权。
- F08、F09–F13 是版本分叉或候选实现层面的发现，不能误写为 main 已有功能；须在选择性移植时重新核对同一 commit 的 Worker/DDL/manifest。
- F14 与最新 APP 接手卡一致：H1 仍 CANDIDATE / NOT FROZEN，Room apply、H2 ACK、H3 cleanup 业务闭环未完成。
- F15：辅助报告记录 main API 返回 protected:false；协作规范不能代替 GitHub 实际保护规则。

## 二、F01 最小止血修复（Draft PR #7）
- PR：https://github.com/sxna-web/XYmonihtml/pull/7
- 分支：`main-ai/worker-migrate-fail-closed-20261201`
- Base：main@d4b026575501e3de12bc2b56e235dda713875001
- 最新 head：`7aa5f5c7eaa9ed777891e69d2db708cbbedcdd7a`
- 修改文件：
  1. `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
  2. `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
- 修复内容：
  - `/api/super/schema-status` 和 `/api/super/migrate` 均拒绝 legacy ADMIN_TOKEN。
  - `POST /api/super/migrate` 对 direct super-admin 返回 503。
  - 删除旧在线 DDL statement catalog 与 POST DDL 实现。
  - 保留 schema-status 为只读过渡接口，并明确它只检查表名，不代表完整 schema readiness。
  - 新增测试覆盖 legacy ADMIN_TOKEN 对两个 schema endpoint 的拒绝，以及 direct super-admin POST migrate 返回 503 且无 DB 写入。
- 最新 Worker blob SHA：`15667ce18bcf995646c70f68a6fd16b21688fcfd`。
- 最新测试 blob SHA：`2436137345e736c71383d1d2d791759eb27ade88`。
- GitHub read-back 已完成。
- **测试尚未执行**：当前 `.github/workflows/worker-auth49-tests.yml` 仅在 main push / workflow_dispatch 触发；PR head 没有 check runs。不得把静态 read-back 写成测试通过。
- PR #7 为 Draft / Open / 未合并；没有部署，没有 D1 操作。

## 三、DEV-A2 Run #193 结果更正
- Run #193：`46596544487`；head `dfa29264fc73261267e25a585540e0a2f1002b36`；最终 FAILURE。
- 第一次 Room instrumentation 实际执行 7 项，其中 6 项通过、1 项失败：
  `StarJumpDeviceIdentityMultiprocessTest.mainAndBgProcessesShareOneIdentityAcrossConcurrentCreationAndBgRestart`。
- 失败断言：`Timed out waiting for probe response 2`。这是实际测试失败，不能仅归因于模拟器基础设施。
- 第二次 fresh emulator retry 期间 ADB 多次 offline；最终安装 split APK 时工具报出 API-level/install 异常，最终 0 tests。
- Kotlin 单测与 Release compile-only 已通过（以该 run 步骤为准）；Room Instrumentation 未通过；最终候选 Source/PATCH 打包与上传步骤未执行。没有新候选 Artifact。
- 下一步必须先检查 probe IPC/响应序号/后台进程生命周期测试，不能盲目重跑或把失败归因于单一 ADB 问题。

## 四、协作与安全边界
- 已在 Issue #4 留言，指定 AL 对 PR #7 做只读反向审查，并复核 F02–F05；AL 不得修改 Worker.js 或测试文件。
- 当前 Worker.js 与 worker-handler.integration.test.mjs 的写入负责人为主 AI；同一时段 AL 只读。
- 未连接真实或 staging D1；未执行 SQL/PRAGMA/DDL/DML；未读取/修改 Secrets；未部署；未合并任何 PR。
- DEV-A2 Run #193 已结束失败；未修改 APP DEV-A2、Room、DeviceIdentity 或相关 Actions。

## 五、下一步
1. 为 PR #7 建立可运行的隔离 CI 验证；在无测试结果前保持 Draft。
2. 只读检查 DEV-A2 第193批失败的 probe IPC 实现，定位 response 2 timeout 根因，再设计最小修复。
3. 继续处理 Worker F02：VIP activation 对 unavailable fail closed；与 F03 trial 原子性分开设计和测试。
4. F04 并发续期、F05 卡密 reveal/export、F06 完整 schema readiness 分批处理。
5. F07 staging schema capture 需用户明确授权后才可访问隔离 staging；生产 D1 始终 default-deny。
6. F08–F13 先完成候选分支逐文件/同 commit 核对，禁止整分支合并。
7. PR #6/#7 均等待主 AI 和项目负责人审查；不合并、不部署。
