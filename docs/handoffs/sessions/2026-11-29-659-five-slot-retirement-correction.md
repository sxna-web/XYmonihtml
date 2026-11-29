# 第659批｜五固定槽位最终废弃纠正记录

日期：2026-11-29  
项目：星跃管理平台 V2.5 / 星跃 APP 动态分组 A+B

## 用户最终决定（最高优先级）

用户再次明确纠正：**删除原五个固定槽位机制，融合为统一的新动态分组机制。** 不得再把“五个固定槽位”写成需保留的业务规则、目标状态或兼容方案。

此前用户已明确：
1. 废弃五个固定槽位及旧静态订阅方式；后续不再按五槽位新增、分配或管理分组。
2. 旧本地历史数据保留，但不覆盖、不擅自删除，也不自动认领为新动态分组。
3. 新动态分组按 VIP 管理员身份与卡密关系动态管理；一张卡密可关联多个分组，一个分组可分配给同一 VIP 管理员名下多张卡密；管理员只能管理自己的卡密/分组；FREE 独立。
4. 采用 A+B 联合方案：A 为 APP 动态分组/节点同步；B 为服务端 generation、删除标记、24 小时清理与客户端 ACK，并统一身份映射。

## 数据边界（不得混淆）

- 删除/废弃的是旧五槽位业务机制和旧静态订阅路径。
- 旧本地数据不得被覆盖、自动转换、自动认领为新动态分组；保留其历史状态，待明确迁移工具/用户主动操作规则后再处理。
- 不得将“保留历史数据”解释成“保留五槽位功能”。
- 不得将“融合到动态分组”解释成“把旧数据自动导入新分组”。
- 新动态分组是唯一后续业务机制；不得双轨恢复五槽位。

## 当前工程状态（本记录时点）

- 候选分支：feature/starjump-worker-dynamic-groups-ab。
- A+B V2 候选迁移：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql。
- CARD mapping 候选迁移：tools/database_migrations/candidate_migrations/APP-CARD-GROUP-MAPPING-001.sql。
- 候选迁移均为 candidate-only，不在 active migrations；不得直接执行真实 D1。
- 最近可核验 CI Run 46246190133（#256）SUCCESS，280 项自动化测试 PASS、Worker syntax PASS；仅 GitHub runner SQLite/Node/mock-D1，不代表真实 D1、Worker runtime、APP Room/真机或生产验证。
- 当前 Worker A+B 已有 generation/events、groups 快照、ACK handler 的候选实现；APP 完整动态同步、Room 原子更新、24h 清理、ACK-after-commit、真实 D1/Worker runtime 尚未闭环。
- APP DEV1 ZIP 用户此前明确表示手上没有；不能声称 APP 端已完成。
- 不得执行真实 D1 DDL/DML、Secrets/bindings、Worker 部署、Staging/生产操作或 PR merge，除非用户另行明确授权。

## 接手强制检查

每次继续前先读取本文件、最新 AI 接手卡、开发进度/测试验收记录、A+B 方案和 schema gap/依赖/回滚文档。遇到任何旧文档写着“保留五个固定槽位”，以本记录和用户上述最终决定为准，并在相关最新接手材料中纠正；不得让过期文字覆盖用户最终决定。

## 本批纠正

此前助手错误地再次写出“保留原来的五个固定槽位”，并错误提出将旧数据按映射关系迁移认领为新动态分组。两项均撤销，以本记录为准。
