# 星跃管理平台 V2.5｜Issue #4 修复清单与上线验收门槛

日期：2026-12-01  
关联审计：`StarJump_V2.5_Issue4_Worker_D1_后台权限上线前独立审计_2026-12-01.md`  
目标仓库：`sxna-web/XYmonihtml`  
目标基线：main `d4b026575501e3de12bc2b56e235dda713875001`  
性质：辅助 AI 提交给主 AI 的复核清单；不是已执行修复，也不是上线批准。

## A. 立即阻断项（P1）

| ID | 修复项 | 最低修复要求 | 必须测试 / 验收证据 |
|---|---|---|---|
| R01 | 禁用 main 的旧 `POST /api/super/migrate` | 默认 503；拒绝 legacy ADMIN_TOKEN；不在 Worker request path 执行 DDL | ADMIN_TOKEN 403；普通 user 403；direct super POST 503；schema-status 只读；确认无 DDL/DML |
| R02 | 完整 schema readiness | manifest 版本固定；检查 tables、columns、indexes、FK、triggers 及 SQL 语义；检查失败 503 | 每缺一张表/列/索引/FK/trigger 均 fail closed；sqlite_master/PRAGMA 查询失败 503；ready 只在完整契约通过时返回 |
| R03 | 修复 node_sync_logs 字段证据 | 对隔离 staging 做获批只读快照；核对 trigger_kind/duration_ms/missing_nodes；单独规划 migration | schema snapshot、字段级 diff、migration dry-run/rollback plan；未获授权不执行真实 D1 |
| R04 | VIP activation fail closed | vipStatus unavailable 时在读取/消耗卡密前 503；不插入 activation、不改变 card status | activation SELECT 失败、异常返回结构、后续 batch 失败均 0 business writes |
| R05 | trial 授予原子化 | 注册用户、7-day trial activation、审计记录保证一致；失败不得返回 trial_days=7 | trial insert 故障注入；用户/审计/trial 不出现部分成功；重复注册/重试幂等 |
| R06 | 并发 VIP 续期 | 不能使用 batch 外读取的旧 until 作为最终续期基准；在数据库事务内按最新有效 entitlement 计算 | 两张不同卡并发激活；最终到期时间累计两张卡天数；同一卡并发仅消费一次 |
| R07 | A+B readiness 前置 | GET V2、ACK、catalog event writer、Owner Transfer 在任何 state initialization 或业务 batch 前先跑只读 readiness | 任一 catalog 表/索引/trigger 缺失时 503，且无任何 INSERT/UPDATE/DELETE；全量 schema ready 才允许进入业务逻辑 |
| R08 | Owner Transfer bind 参数 | 重构 10+8E+5M 展开绑定；保留一个原子业务 batch，不得拆分为可能部分成功的多个 batch | E=0/1/12/1000，M=0/1/18/100 等边界；单条 statement <=100 binds；任一 CAS/trigger 失败全批回滚 |
| R09 | Worker / DDL / UI / APP 版本整合 | 以当前 main 为基线选择性移植，不整分支 merge；明确每个文件唯一负责人 | API route map、权限矩阵、migration manifest、UI API mapping、APP 协议版本均指向同一 commit/版本 |
| R10 | APP A+B 业务链路 | H1 冻结后由 APP 主任务完成 Coordinator → Planner → Room atomic apply → H2 receipt/ACK → H3 cleanup | H1 双端调用链一致；Room transaction rollback/LKG；ACK-after-commit；离线恢复/24h cleanup；Android build 与 Room instrumentation |

## B. P2 风险与完善项

| ID | 修复项 | 最低修复要求 | 验收证据 |
|---|---|---|---|
| R11 | VIP 卡密明文 | 默认列表脱敏；独立 reveal/export 权限；每次 reveal/export 审计 | 普通 admin 无权；super direct session 可按需查看；审计先于明文返回；审计失败不显示 |
| R12 | ACK conflict 错误映射 | 统一 H2/H3 marker 与 Worker catch | 同 hash replay 幂等成功；不同 hash 409；SQLite/Worker mock 的 status/body 一致 |
| R13 | A+B schema manifest | 从同一 candidate commit 的 migration SQL 重新生成；校验 4 表、4 索引、15 triggers | manifest source commit、Worker blob、DDL blob 一致；每个 trigger 的 tbl_name/event timing/SQL body 有证据 |
| R14 | main Worker tests | 为当前 main SHA 增加 Worker Handler、Auth Adapter、migration fail-closed、VIP activation 和注册原子性测试 | GitHub Actions 在实际 PR head SHA 全绿；日志可复核；不引用其他分支的成功结果代替 |
| R15 | main branch protection | PR-only、review、required checks、禁止 force push/删除 | GitHub API 返回 protected=true 或 ruleset 生效证据 |
| R16 | 管理后台 UI | 将正式 HTML 页面与 Worker route/auth contract 对齐；移除把 mock 页面当生产后台的描述 | 每个 UI API 调用均有 Worker route、请求/响应 schema、角色/scope/owner 测试 |

## C. 建议实施顺序

1. **安全止血**：先由主 AI 确认文件负责人，在 main 基线上禁用旧 migration POST；不执行任何真实 D1 操作。
2. **schema 证据**：获批后对隔离 staging 只读采集 schema；不得连接生产 D1。
3. **VIP 原子性**：补 fail-closed、trial atomicity、并发续期和故障注入测试。
4. **A+B readiness 与 DDL**：从候选迁移生成 manifest，先完成只读 readiness，再接入任何 catalog state 写入。
5. **Owner Transfer**：修复 bind 上限并保证 card、entitlement、mapping、history、catalog event、idempotency、audit 同批原子性。
6. **版本整合**：主 AI 选择性整合 Worker、DDL、后台 HTML 与 APP 协议；禁止整分支合并旧候选线。
7. **分层验收**：本地单测 → SQLite/Node D1-shape → Workerd/隔离 Worker → 获批 staging D1 → APP Room/真机；每层分别标注，不得跨层宣称通过。
8. **上线批准**：主 AI 完成最终审查；只有主 AI/项目负责人可决定 merge、部署、生产迁移。

## D. 测试边界声明

- Node / SQLite / Mock D1 / GitHub Actions 只能证明对应测试模型下的行为。
- 不能证明 Cloudflare D1 当前真实 schema、真实 D1 transaction behavior、Worker production bindings、真实用户数据或 APP 真机完整链路。
- 真实 staging schema capture 需要单独授权；生产 D1、Secrets、部署和发布不在本辅助任务权限内。
- 本清单所有条目当前状态均为 **待修复 / 待主 AI 复核**，不能将其视为已完成。
