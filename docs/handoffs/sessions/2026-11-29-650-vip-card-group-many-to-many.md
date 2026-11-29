# 2026-11-29｜VIP 卡密与动态分组多对多分配规则确认

- 日期：2026-11-29
- 项目：StarJump APP 6.00.50 Dynamic Groups A+B
- 仓库：sxna-web/XYmonihtml
- 本记录性质：用户业务规则确认与设计/协议文档更新；不是业务代码实现、数据库迁移或部署证明。

## 1. 用户本轮确认

用户对“一张卡密可关联几个节点分组、一个分组可关联几张卡密”的基数规则回复：“按 vip 管理员分配或你建议”。

据此采用并正式记录建议：**同一 VIP 管理员作用域内，CARD 卡密与 CARD 节点分组采用多对多关联，由 VIP 管理员自行分配。**

- 一张卡密可关联一个或多个 CARD 分组。
- 一个 CARD 分组可关联同一管理员名下多张卡密。
- 新卡密默认先分配一个分组仅是后台默认操作体验，不是数据上限。
- 显式关联表只禁止相同 `(admin_user_id, card_id, server_group_id)` 重复，不设单卡单组或单组单卡唯一约束。
- 每次关联必须由服务端验证卡密和分组的真实管理员归属；跨管理员关联拒绝。
- APP 对同一管理员的同一 server_group_id 聚合成一个分组展示，但保留完整 card_id / entitlement_id 来源关系。
- 移除一条卡密关联或某张卡密失效时，只有设备不再通过任何其他有效卡密/entitlement 获得该组，才撤销该设备对该组的可见性；不能误伤共享该组的其他有效卡密。
- FREE grant / FREE 分组继续独立，不进入 CARD mapping。
- 关联变更、操作者、时间、前后关系和 generation/event 必须可追溯；卡密原文不得进入 URL、关联键或日志。

## 2. 实际修改

1. main 主设计：
   - 文件：`docs/app/versions/6.00.50/APP_动态分组与服务端生命周期A+B联合实施设计_V1_2026-11-29.md`
   - commit：`21f6bc0e852411c09b6e9a29f7c760e026118f9b`
   - 新 blob：`d2c23fdcd68e11f344f7f31c7307300fb62a71c6`
   - 将原待确认 cardinality 改为用户本轮确认的管理员 scope 多对多，并补充共享分组授权聚合和撤权保护。

2. Worker 候选协议：
   - 分支：`feature/starjump-worker-dynamic-groups-ab`
   - 文件：`docs/backend/StarJump_APP动态分组A+B统一API与生命周期协议_V2_2026-11-29.md`
   - commit：`3743ae0212f39ee26482c8fc044449018e2f538f`
   - 新 blob：`c5056c8629e753e11f0a3eef03d3c33247ecb575`
   - 将原待确认 cardinality 改为正式多对多协议语义。

## 3. 影响分析

- 预期数据模型采用管理员作用域的 card-group mapping 关系表；不能在 card_id 或 server_group_id 单列上设置排他唯一约束。
- 需要保留 mapping 状态/历史和审计事件；业务变更与 admin-scoped generation/event 必须原子提交。
- APP snapshot 必须按设备实际有效 entitlement 聚合组，并在撤权时计算其他有效授权是否仍提供同一组。
- 该规则不改变每个 VIP 管理员最多一个 FREE 分组、FREE grant 永久独立、管理员归属校验和多管理员隔离规则。
- 未修改 Worker/APP 业务代码、数据库 schema、D1、Cloudflare 配置、Secrets 或部署工作流。

## 4. 测试与验证

- 文档更新调用成功并返回 GitHub commit SHA。
- 本记录创建后应由后续归档步骤读回核验。
- 本轮未运行自动化测试；未执行 Kotlin/Gradle、SQLite、Worker handler、真实 D1、Staging、生产或 APP 真机测试。
- 不得将本轮文档规则更新称为多对多功能已编码或已上线。

## 5. 未完成事项与风险

1. 需要在候选 Worker 现有 CARD mapping 实际 SQL/adapter/handler 中核对是否已经完整支持一卡多组、同组多卡；本轮没有修改业务代码。
2. 需要为共享分组做测试：两张有效卡密授权同组，撤销其中一张后另一张仍可见；两张均失效后才对设备撤销。
3. 需要确认多卡多组情况下 GET groups provenance、设备 snapshot diff 和 generation/event 的幂等行为。
4. APP DEV1 ZIP 本体仍按项目记录处理；未取得源码包前不能实施 APP V2 客户端闭环。
5. 真实 D1 DDL/DML、Worker 部署、Cloudflare 修改、Staging/生产和 PR merge 均未执行。

## 6. 回滚与下一步

- 本批仅文档变更；可在相应分支分别对上述两个文档提交执行 Git revert，不重写历史。
- 下一步优先只读审计 Worker CARD mapping SQL/adapter/handler 的真实 cardinality 和撤权聚合实现；若发现不支持，再在候选分支提出最小兼容补丁及 SQLite/mock-D1 测试。
- 不执行真实 D1、部署或合并，除非用户另行明确授权。
