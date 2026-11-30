# 第717批会话记录｜Owner-transfer精确SQL与H2/H3结果契约

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-717
- main起始HEAD：`b550a0fe9dca75ad6c043206f1002779c9001e29`
- candidate HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：diverged，candidate ahead 894 / behind 611，merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`，132项文件差异。
- 报告：`docs/audits/StarJump_Worker49第717批owner-transfer精确SQL与H2H3结果契约审计_2026-11-30.md`

## 本批实际执行
1. 重新读取AGENTS、README、功能基线、目录规范、工具可靠性总方案、Batch77、最新接手卡、开发进度、第716批报告/会话、DEV-A2实施记录。
2. 重新比较main/candidate分支；读取candidate Worker.js、Protocol66 owner-transfer SQL plan/adapter、APP-GROUP-SYNC-002 migration。
3. 读取DEV-A2 hash相关第684/685/686/695/698批审计；检索当前main是否存在新的Kotlin canonicalizer/固定向量证据。没有获得新的APP源码证据，不重复要求用户上传。
4. 查询Cloudflare官方D1 Limits、D1Database.batch和D1Result文档，确认batch顺序/回滚、结果数组索引、meta.changes、单条statement参数限制和30秒请求时限。

## 新增实质结论
- **D1 bind limit bug：**owner-transfer assert绑定数为`10+8E+5M`，当前允许E≤1000、M≤100，超过12个entitlement或少量mapping即可能超过D1单条SQL 100 binds限制。建议entitlement/mapping/old/new group各用一个JSON snapshot bind，count+anti-join精确CAS。
- owner-transfer完整语句顺序已细化：CAS → idempotency → mapping revoke/history → card/entitlement owner update → 双边state init → old/new全组逐条event → audit → final SELECT。预计`13+M+G_old+G_new`条语句。
- D1官方文档未给固定batch statement count上限；每条statement限制仍适用，batch整体受30秒查询时限。D1保证batch内顺序串行、单条失败整批回滚、结果按statement顺序返回。
- 四个竞态补丁具体化：user group PUT、member POST、source attach、activated card disable。
- H2/H3专用hash conflict trigger方案：新候选migration 003，使用RAISE(ABORT,稳定marker)，H3改精确ON CONFLICT DO NOTHING；仍未实施。
- ACK结果使用记录insert statement index并汇总meta.changes；因APP DTO源码不可读，建议保留旧ack_count并增加inserted/replayed/requested字段，待兼容核验。
- DEV-A2实施记录只有事务后ACK/WorkManager重试的行为描述；H3跨进程重启复用同一hash、Room持久化字段、canonicalizer版本与固定向量仍无源码证据。

## 测试与安全
- 本批未运行任何测试命令、Node、SQLite、Miniflare或workerd。
- 未执行SQL/migration；未连接真实D1/Cloudflare。
- 未修改Worker/APP/DDL/API/test/workflow/Secrets/bindings。
- 未cherry-pick/merge/部署。
- Batch77真实D1 default-deny；Miniflare仍须OS级禁网隔离。

## 状态
`OWNER_TRANSFER_SQL_SEQUENCE_SPECIFIED / D1_BIND_LIMIT_BUG_FOUND / RACE_PATCH_DIFFS_SPECIFIED / H2_H3_ERROR_AND_RESULT_CONTRACT_REFINED / NO_CHERRY_PICK`

下一批优先任务见报告第9节。
## 归档提交索引
- 报告初始创建commit：`7ae2d4ae22a2342cee975948e1e6aad35132b68b`。
- 报告最终修订commit：`8bc3d7ed3fc8ded67e08d2f3e91c5bafaef9308f`；最终blob：`a0cf980b89f37088ee2c8e5a5992c8780f5efc8a`。
- 本会话记录初始创建commit：`79871056b541b66151fb00756b2cf6d80b6bf094`。
