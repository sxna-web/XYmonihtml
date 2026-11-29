# 第667批会话记录｜APP FREE 可见性 generation 修复

日期：2026-11-29
项目：星跃管理平台 V2.5 / APP 动态分组 A+B
Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`

## 1. 本批目标与恢复依据

- 用户要求继续推进动态分组，不重复要求上传已核查过的文件。
- 已读取根目录 `AGENTS.md`、V2.5 功能基线、开发进度、最新 AI 接手卡、第666批会话记录、A+B 联合设计、DEV-A1/DEV-A2 实施记录、A+B V2 Worker 协议记录。
- APP DEV-A2 最终 ZIP/PATCH 在 main 的归档目录仍未出现；本批不伪造 APP 二进制已上传，也不因该阻塞停止可独立推进的 Worker 候选审计。
- Worker 候选分支开始 HEAD：`e37707aace95ba7104f4f3896fe5238e03925e25`。

## 2. 发现的问题

静态审计 Worker49 的 APP 可见目录 mutation paths 时发现：

- 超级管理员路由 `PUT /api/super/app-perms/:adminId` 可修改 `admin_app_perms.free_group_enabled`。
- APP groups V2 查询会按该开关过滤 FREE 分组，但原路由只更新权限表并写审计，没有追加该管理员的 catalog generation/event。
- 结果可能是 APP 在同一 generation 下读到不同 FREE 可见性内容；DEV-A2 parser 对同 generation 内容变化会拒绝覆盖 last-known-good，造成免费分组开关变化无法稳定同步。
- 此问题影响目标管理员的 FREE 分组可见性，不应撤销 `app_free_grants`，也不得影响 CARD 分组、其他管理员或历史授权。

## 3. 实施修改

### Worker 代码
文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`

- 当请求明确包含 `free_group_enabled` 且有效值与当前值不同，预读目标管理员当前 APP groups，并构造管理员范围 catalog refresh events。
- 将权限 upsert、catalog event statements、group-set guard、旧开关值 compare-and-swap guard 和审计写入放入同一个 D1 batch。
- 仅为目标管理员现有分组写 refresh event；不扫描或改写其他管理员。
- 开关未变化或请求未提供该字段时不产生多余 generation/event。
- 并发期间开关值已变化时返回 409 `APP_FREE_GROUP_STATE_CHANGED`，避免用过期预读发出错误目录版本。
- 不删除/撤销 `app_free_grants`；FREE 开关仅控制现有 FREE 组可见性，CARD 权限路径不变。
- Worker 修改提交：`fdec502c87b58586cc5b5c3f9c09fdc5f2ac0390`。

### 自动化测试
文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`

新增：
1. FREE 开关从开到关时，权限更新与 catalog events 同一 batch；只为目标管理员的两个组发出 refresh events；CAS guard 存在。
2. FREE 开关设置为当前值时，不发出 catalog events。

并在 mock 中补充对应 admin group catalog 预读查询结果。
测试文件提交：`4740dad0646b4f949789a2bb5c0ede8dbef8c31c`。

## 4. 测试证据

GitHub Actions：
- Workflow：StarJump Dynamic Groups Lifecycle Schema V2
- Run：`46263028519`（#282）
- 测试 HEAD：`4740dad0646b4f949789a2bb5c0ede8dbef8c31c`
- 结果：SUCCESS
- Worker handler integration：146/146 PASS，0 failed。
- Worker syntax：PASS。
- 同一 workflow 其他隔离 Python/Node 测试组分别运行 25、8、7、28、12、21、28、8、10 项，均 PASS；合计 293 项自动化测试通过（其中 Worker handler 146 项）。
- Run #281（代码提交 HEAD `fdec502c87b58586cc5b5c3f9c09fdc5f2ac0390`）亦 SUCCESS；最终以含新增测试的 #282 为准。
- Worker 文件和测试文件已从 GitHub 候选分支复读，blob SHA 分别为：
  - Worker.js：`ec3584884eec03433c16d74bcb2389387bb23b74`
  - integration test：`e50ba6a2beec31a099264fb10108e2b8705f4bbe`

测试边界：
- 这是 GitHub Actions runner 的 SQLite/mock-D1/Node 自动化验证；mock 断言验证事件和权限更新的同批结构及作用域。
- 没有连接真实 Cloudflare D1；没有真实 D1 并发竞态验证、Worker runtime 验证、Staging/生产验证或 APP 真机验证。
- 未部署 Worker、未执行 DDL/DML、未修改 Secrets/bindings、未合并分支或 PR。

## 5. 影响、回滚与风险

- 影响范围：仅候选 Worker 的超级管理员 APP 权限设置路由及其集成测试。
- 数据库结构：无 schema/DDL 变更。
- 兼容性：不改变 API 请求/响应字段；增加内部 generation refresh 和 stale-write 409。
- 回滚：在候选分支 revert `fdec502c87b58586cc5b5c3f9c09fdc5f2ac0390` 与 `4740dad0646b4f949789a2bb5c0ede8dbef8c31c`，或回退到开始 HEAD `e37707aace95ba7104f4f3896fe5238e03925e25`；不触碰 main 业务代码/生产。
- 剩余风险：测试没有实际执行 D1 SQL 事务/并发行为；还需对所有 APP 可见 mutation path 做最终独立审计。APP DEV-A2 二进制归档、完整 Android Gradle build、Room instrumentation、真实端到端和设备测试仍未完成。

## 6. 下一批首要任务

1. 对候选 Worker APP 可见 mutation paths 做独立覆盖矩阵复核，重点核查 `admin_app_perms`、FREE grant、CARD mapping、entitlement rebind/expiry、source/node/group/member 变更，确认每个影响目录的变化都与 generation event 同批原子提交。
2. 对发现的遗漏按最小范围补丁和回归测试处理；继续保持候选分支独立。
3. APP DEV-A2 ZIP/PATCH 上传归档仍待核验；文件出现后先核对大小、SHA-256 和 Git blob，再运行 Android 构建。
4. 不执行真实 D1 migration、Worker 部署、Secrets/bindings 修改、Staging/生产变更或 PR merge，除非用户另行明确授权。
