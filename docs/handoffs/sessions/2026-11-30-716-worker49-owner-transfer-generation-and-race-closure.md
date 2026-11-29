# 第716批会话记录｜Owner-transfer 双边 generation 与条件写竞态闭包审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-716
- main 起始 HEAD：`855ca174365ba479f8698622402045def557e8ee`
- candidate HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：diverged，candidate ahead 894 / behind 604，merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`，132 项文件差异。
- 报告：`docs/audits/StarJump_Worker49第716批owner-transfer双边generation与竞态闭包审计_2026-11-30.md`；创建 commit `a421e32a6b2c0d3f73206d5e0bcde828f6f7f766`。

## 1. 本批实际读取
- 根目录 AGENTS.md、README.md、V2.5 功能基线、目录归类规范、工具可靠性总方案；
- Batch77 disposable D1 admission contract；
- 最新 AI 接手卡、开发进度、第715批报告和会话；
- APP DEV-A2 动态同步实施记录；
- main/candidate Worker.js、candidate APP-GROUP-SYNC-002 migration、Protocol66 owner-transfer SQL plan/adapter/spec、card-group-admin SQL plan。

## 2. 实际新增结论
1. owner-transfer SQL plan 仅为旧 owner 原 card mapping group 写 event；新 owner 完全没有 admin-wide refresh；旧 owner无mapping时也没有event。双边 group snapshot CAS + 双边 state 初始化 + 双边完整 group refresh 必须进入原 owner-transfer 单一 batch。
2. 新增 source attach race：user route 先预读 source ownership，批内 INSERT 又要求 ownership EXISTS，但 catalogPlan.guard 没有复核 source_ownership；并发撤销 ownership 时可能 INSERT 0行仍发group upsert。
3. 新增 activated-card disable race：先读卡和admin groups，批内 UPDATE 只按 id/admin 条件执行，无 card snapshot CAS / changes assertion；并发 owner变化/删除时可能 0行写仍发旧admin refresh并返回成功。
4. 第715批 user group PUT/member POST race再次逐行确认；二者缺批内 group/admin assert，条件写可能0行但事件无条件写入。
5. entitlement expiry maintenance 已有完整过期 entitlement 集合 CAS；admin-wide refresh helper 已有 group集合 CAS。redeem、FREE grant、FREE开关、rebind路径也有对应的部分状态/集合断言，未将其误列为相同缺口。
6. H2同代异hash和H3同device/event异result_hash仍需同batch显式冲突assert；H3 ack_count当前为请求数组长度。DEV-A2 result_hash跨进程稳定性证据仍不足。

## 3. 设计决定
- owner transfer refresh old/new admins 的完整group集合，不只card mappings；包括public/assigned/free/card及enabled/disabled组。
- 双边state row即使group集合为空也应在batch内初始化；空集合不伪造event，不推进generation。
- 两边event、card owner、entitlement owner、mapping/history/audit/idempotency全部在一个batch；不能分批提交。
- 组事件逐条插入前必须确认D1 batch statement数量边界；若改bulk insert，必须验证有序多行INSERT与generation trigger顺序。
- APP DEV-A2完整快照依赖Room单事务提交和generation ACK；仍需额外验证old scope消失、old FREE grant保留、新owner scope出现时的本地差异清理。

## 4. 测试/执行边界
- 本批未运行任何测试命令、Node、SQLite、Miniflare或workerd。
- 未执行SQL/migration；未连接真实D1/Cloudflare。
- 未修改Worker/APP/DDL/API/test/workflow/Secrets/bindings。
- 未cherry-pick/merge/部署。
- 真实D1按Batch77 default-deny；Miniflare须先有OS级禁网环境。

## 5. 状态
`OWNER_TRANSFER_BIDIRECTIONAL_REFRESH_DESIGNED / CONDITIONAL_WRITE_EVENT_RACES_EXPANDED / H2_H3_ATOMIC_PATCH_SPEC_REFINED / NO_CHERRY_PICK`

下一批第一优先见报告第8节。