# 第736批会话｜DEV-A2 P1 parser / Room v10候选实施

日期：2026-11-30  
仓库：`sxna-web/XYmonihtml`  
候选分支：`feature/starjump-app-dev-a2-rebuild`  
最新HEAD：`a11e5423dbafd7b6b0677c0f1c17f4259707d56c`

## 已完成工作

1. 以已验证DEV-A1 Artifact `15351530659`为输入，创建独立overlay和候选分支。
2. 实施Worker49 V2严格JSON parser：数据类型/整数边界、admin scope、组/节点/事件唯一性、FREE组约束、CARD错误与节点完整性门禁、墓碑期限校验。
3. 实施Room v10增量schema：remote group/node mapping、device/admin sync state、device/event tombstone、device/event ACK outbox。
4. 所有本地映射与ACK按deviceId隔离；DAO使用ABORT + UPDATE，避免REPLACE级联删除。
5. 新增JUnit parser测试（扩展11项）和SQLite迁移测试；保留DEV-A1原有6项测试。
6. 创建隔离GitHub Actions验证流程：从DEV-A1 artifact重建工作目录，应用overlay，跑测试/compile，生成patch并对干净DEV-A1执行apply check和round-trip，再生成ZIP/PATCH Artifact。
7. 创建实施计划，记录P2-P7门槛和APP-E01至E12差距。

## 已有测试证据

- DEV-A1 Python 6/6 PASS。
- P1 SQLite迁移测试在最新Run `46370814201` 的预检步骤SUCCESS。
- 早期候选Run `46368517130` 的JUnit 6/6 PASS、`compileOssReleaseKotlin` PASS；测试报告Artifact `15354021259`。
- 早期源码打包round-trip失败原因为构建副产物目录污染；workflow已改为显式stage候选文件、排除生成目录、清理Python bytecode。
- 最新Run `46370814201` 仍在Build LibCore AAR，尚未验证最新DAO改动、扩展11项JUnit及最终patch/ZIP工件。

## 重要边界

- 这只是P1基础候选，不是完整DEV-A2。
- H1/H2/H3未冻结，未写hash canonicalizer。
- API仍缺groups V2/ACK调用链；现有token query transport安全风险未解决，不能单边迁移。
- 未实施snapshot atomic/LKG/H2、24h cleanup/H3、WorkManager/ACK、FREE/CARD/expiry及UI接入。
- 无Room instrumentation/真机/真实端到端。
- 不接真实D1、不执行SQL/PRAGMA、不读Secrets、不改Worker/DDL、不部署、不merge/cherry-pick。

## 下一步

- 首先等Run `46370814201`完成。若成功，下载Artifact、核对ZIP/PATCH SHA与apply round-trip；若失败，依据具体日志修复后只重跑最新候选。
- 完成P1后先冻结H1/H2/H3和token双端迁移协议，再实施P3/P4。
