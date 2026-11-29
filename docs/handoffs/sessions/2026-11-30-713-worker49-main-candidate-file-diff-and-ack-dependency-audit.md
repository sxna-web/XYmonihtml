# 第713批会话记录｜main与候选分支逐文件差异及ACK依赖闭包审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-713
- main本批开始HEAD：`3853b516cce1c203de55c751ee670a486b149aaf`
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 比较：diverged，ahead 894 / behind 592，merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`，compare返回132项文件差异。

## 1. 本批读取

重新读取main AGENTS.md、README.md、功能基线、开发进度、工具可靠性总方案、最新AI接手卡、Batch77 D1准入契约。候选分支AGENTS/README也读取；以main的强制协作规范为准。

## 2. 逐文件核验结果

- Worker.js：main 267,812字符，候选373,806字符，blob不同；main只导入Auth adapter，候选额外直接导入Protocol66四个handler/service/D1 adapter。
- Auth adapter：main与候选不同。候选增加sources DELETE配置关联、app-cards groups PUT配置关联动作映射；Authorization CORE-AUTH-47模块两分支blob相同。
- Handler integration test：main 7,388字符，候选147,604字符；不可整体替换。
- SQLite兼容测试：main不存在，候选独有。
- workflow：main不含SQLite步骤，候选含SQLite步骤且push监听feature分支。
- APP-GROUP-SYNC-002：main不存在，候选独有四表候选migration。

## 3. ACK/H2/H3结论

候选Worker有catalog event表读写及POST /api/app/groups/ack路由；main Worker当前仅确认GET /api/app/groups，未发现ACK POST。候选Worker仍没有ACK_RESULT_HASH_CONFLICT guard；H2同代snapshot_hash仍会被UPSERT更新。SQLite测试fixture hash guard不等于Worker实现。

## 4. 依赖闭包结论

候选Worker直接依赖Protocol66四模块；其中两个D1 adapter又依赖两个SQL plan。上述6个Protocol66模块在main对应路径均不存在。Auth47 authorization.mjs在main与候选blob一致。不能只复制Worker.js，也不能将Protocol66整组自动视为ACK最小依赖。

候选migration创建app_admin_catalog_state、app_admin_catalog_events、app_device_admin_sync_state、app_device_catalog_event_acks四表；main不存在该候选migration。不得执行。

## 5. 本批结论

状态：`ACK_FEATURE_ABSENT_FROM_MAIN / DEPENDENCY_CLOSURE_INCOMPLETE / NO_CHERRY_PICK`。

本批只读审计，没有修改业务源码、测试、workflow或DDL；没有cherry-pick/merge；未连接真实D1、未执行SQL；未安装/启动Miniflare；未访问/修改Secrets/bindings；未部署。

详细报告：`docs/audits/StarJump_Worker49第713批main候选逐文件差异与ACK依赖闭包审计_2026-11-30.md`。

## 6. 下一步

从候选Worker中按ACK/H2事件同步函数边界提取静态依赖；核对main Worker的APP组路由、鉴权和batch事务插入点；剥离Protocol66 card-group-admin/owner-transfer路由；独立审查四表候选DDL；设计ACK最小回归测试。完成前不写业务代码、不cherry-pick。真实D1继续default-deny。
