# 第687批会话记录｜Worker49动态目录排序SQL缺失稳定键审计

- 日期：2026-11-29
- Worker候选分支HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- Worker.js blob：`8b91ea34c185c80d855fb9670ed21b3e44ef8d2e`
- integration test blob：`709ca3d316a5de69bc0f19b57cbd78fa205aa7de`
- 本批只读静态审计，无业务代码/测试修改。

## 读取资料

按AGENTS要求读取：AGENTS.md、README、功能基线、开发进度、最新AI接手卡、工具可靠性总方案、第686批哈希固定向量草案；随后读取Worker候选分支Worker.js与worker-handler.integration.test.mjs。

## 关键发现

- groupNodeList: `ORDER BY n.name ASC LIMIT 2001`，同名节点无node ID tie-break，影响响应顺序与2000条截断边界。
- V2 public/assigned: admin + mode priority + sort + created_at，缺group ID tie-break。
- V2 CARD: admin + sort + created_at + card_id，缺group ID及entitlement ID最终键。
- V2 FREE及expired/FREE-only: sort + created_at，缺group ID。
- V2 tombstones: admin + generation，缺event_id。
- legacy public/assigned、FREE、CARD查询也存在同类缺键。
- groupMap按首次插入顺序构造响应groups；catalog filter保留相对顺序；nodes直接按SQL结果顺序输出。
- 现有测试覆盖授权与不完整节点边界，但未发现专门断言这些并列排序键。

## 最小修复建议

只给SELECT ORDER BY追加稳定唯一键，不改筛选/权限/响应字段：
- nodes: `n.name ASC, n.id ASC`
- groups: 现有排序后追加`g.id ASC`
- CARD: group ID后追加card_id、entitlement ID
- tombstones: 现有admin/generation后追加event_id
- legacy路径同样补group ID稳定键。

建议增加SQL tie-break断言和反向fixture顺序测试。mock测试不能代替真实D1/SQLite排序验收。

## 决策边界

- 本批不实施排序代码修复，因APP DEV-A2实际本地排序/hash canonicalization尚不可读。
- 不改变FREE/CARD、多管理员、过期、ACK、节点共享/墓碑语义。
- 不涉及DDL/DML；未部署/merge。
- 未运行Node tests/node --check/CI、真实D1/Worker runtime、APP Gradle/Room/真机、Staging/生产。
- DEV-A2本体仍不可读；未下载/解压/复算SHA。

## 下一步

先核验是否有新的DEV-A2可读源码路径；如无，准备精确测试补丁计划，但等待APP排序/哈希兼容证据后再实施Worker SQL tie-break。
