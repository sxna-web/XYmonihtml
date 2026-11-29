# 2026-11-29｜第656批 CARD owner-transfer 业务阻断复核与候选代码撤回

- 项目：星跃管理平台 V2.5 / StarJump APP CARD 多对多分组
- 用户指令：继续
- 最终状态：**owner-transfer 仍未实现，继续等待用户确认业务规则**。
- 候选分支：feature/starjump-worker-dynamic-groups-ab
- 撤回后候选 HEAD：8d968cdf4ca992ca27c0ebbacba5bd900a9e5c4f

## 1. 必须先读取的既有阻断

开始后重新读取 main：
- AGENTS.md
- 最新 AI 接手卡
- 第655批独立会话记录
- CARD owner-transfer 影响分析
- 当前开发进度与 A+B 生命周期实施记录

第655批已经明确记录：用户没有确认“已激活/已使用卡密是否允许转移”。如果只更新 app_cards.admin_user_id，旧 app_entitlements.admin_user_id 与 card owner JOIN 将失配，设备可能失去 CARD 目录访问；FREE grant 又是独立 admin scope。该规则是实施阻断，不可因用户只说“继续”而推定同意。

## 2. 本批误启动的候选实施与纠正

本批在候选分支短暂创建过：
- CARD owner-transfer SQL plan；
- D1 adapter；
- owner-transfer idempotency migration/table；
- Worker super-admin route；
- Node/SQLite tests 与 CI step。

复核第655批阻断后确认：短暂候选实现允许对 used card 执行 owner change，但没有按已批准规则处理 entitlement/device continuity/FREE grant。即使 SQL batch、history、audit 和 mock-D1 tests 通过，也不能覆盖业务政策缺口。

因此已撤回全部 mutation 实现：
- Worker49 不再导入 owner-transfer adapter，也不再路由 /api/super/app-cards/:cardId/transfer-owner；
- 删除 card-owner-transfer SQL plan、D1 adapter、migration 与对应 tests；
- 从 CI 中移除 owner-transfer migration/实现测试；
- 保留候选分支的 CARD_OWNER_TRANSFER_ATOMIC_SPEC.md，仅作为 BLOCKED/DRAFT ONLY 草案，已追加撤回说明。
- 保留此前无关的 CARD group mapping、共享 group fixtures 和第654批修复。

## 3. 测试结果的正确解释

- 临时实现状态的 Run 46236666899 曾显示 258 项通过，但该实现随后已撤回；此结果不得作为当前功能交付、合并或部署验收。
- 撤回后当前候选 HEAD：8d968cdf4ca992ca27c0ebbacba5bd900a9e5c4f。
- 撤回后 Run 46236974945 SUCCESS：SQLite schema/lifecycle 8、Worker bulk SQL 7、CARD mapping/admin SQLite 28、CARD group SQL plan 12、CARD group D1 adapter 21、CARD service/handler 28、Worker integration 131，合计 235 项通过；Worker syntax PASS。
- 上述均为 GitHub runner SQLite/Node/mock-D1 测试，不是真实 D1、Cloudflare Worker runtime、Staging、生产或 APP 真机验证。

## 4. 当前真实状态

- 当前 Worker49 无 super CARD owner-transfer route/service。
- 当前分支没有 owner-transfer DDL/migration、SQL plan、D1 adapter 或 mutation tests。
- 未执行真实 D1 DDL/DML；未部署 Worker；未触碰 Secrets/bindings；未合并 PR；未构建/签名 APK。
- DEV1 APP ZIP 仍未取得；APP Room/WorkManager/ACK/24h cleanup仍未完成。
- owner-transfer 仍是业务规则待确认，不是代码任务可自行决定的技术细节。

## 5. 等待用户回答

唯一优先确认问题：**超级管理员是否允许转移已经激活/使用过的卡密？**

- 若不允许：后续实现只允许未激活、未使用、正常、未手动停用、未过期的卡密；已激活/已使用卡密 fail closed。
- 若允许：先确认旧 entitlement 是否转移/重绑及原设备连续性；FREE grant 是否继续只保留旧 admin scope，还是需要额外授予新 owner。规则冻结前仍不实施 mutation。

任何后续 AI 继续本项目，必须先读取本记录和第655批阻断，不得把临时 Run 46236666899 或已撤回候选实现误当作当前代码。
