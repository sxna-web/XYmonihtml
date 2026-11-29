# 第680批会话记录｜Worker49 ACK Body/Query字段边界与迁移测试分层审计

- 日期：2026-11-29
- 仓库：`sxna-web/XYmonihtml`
- Worker候选HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- 用户指令：继续星跃APP动态分组A+B。

## 目标
按第679批计划，核验ACK请求的身份字段与业务字段边界、过期token授权范围、ACK原子写入条件和旧GET/新POST测试分层。

## 实际执行
1. 重新读取AGENTS、README、功能基线、开发进度、最新接手卡、工具可靠性总方案、第679批报告，以及Worker49源码/测试和DEV-A2实施记录。
2. 读取ACK Handler `appGroupsAckForDevice`、`readJson`、`verifyEntToken`、路由入口及对应integration tests。
3. 确认当前路由为POST `/api/app/groups/ack`；query携带device_id与重复token；JSON body携带schema_version、applied_generations、acks。
4. 确认ACK逐条验证设备历史entitlement与token的HMAC绑定，active状态不是ACK scope的前提；当前测试明确覆盖expired entitlement token ACK已应用tombstone。
5. 确认FREE grants也加入ACK管理员scope；FREE-only设备可以不带CARD token。ACK scope按实际提交凭证匹配，不应照搬Groups V2完整token-set语义。
6. 确认applied_generations与acks各最多100项；重复管理员progress/event_id拒绝；generation/hash/event/tombstone/deadline/applied-generation均有服务端校验；应用状态与event ACK进入同一个D1 batch。
7. 确认Worker仅校验snapshot_hash/result_hash为64位hex并存储，不重新计算客户端快照/结果hash。
8. 识别新POST严格性差距：schema_version目前Number coercion；存在但非数组的applied_generations/acks静默按空数组；device_id先trim/截断；token数量先去重再限额；readJson允许缺Content-Type；路由缺专门405/Allow。
9. 形成候选DTO：将device_id、entitlement_tokens迁入Body，保留schema_version/applied_generations/acks；标明字段名与兼容窗口待DEV-A2源码和双端评审冻结。
10. 建立旧GET兼容、新POST body-only、原生Request缺Content-Type、Groups/Links/ACK授权隔离的测试矩阵。

## 产物
- 审计报告：`docs/audits/StarJump_Worker49_ACKBodyQuery字段边界与迁移测试分层审计_第680批_2026-11-29.md`
- 会话记录：`docs/handoffs/sessions/2026-11-29-680-worker-ack-body-query-boundary-audit.md`
- 同步更新开发进度与最新AI接手卡。

## 结论
- 新POST只迁移device_id与entitlement_tokens到Body；ACK业务数组结构保留。
- ACK可用历史/过期token仅证明原设备历史ACK scope；不恢复Groups/Links读权限。
- FREE grant可单独建立管理员ACK scope。
- 不把ACK完整token-set规则与Groups V2混同；不把过期token权限扩散到其他接口。
- DEV-A2源码本体不可读前不冻结DTO、不单边修改Worker。

## 验证状态
- 只读静态审计；未运行Node tests、node --check或新CI。
- 未运行Android Gradle/Room/真机；未执行真实D1/Worker runtime/Cloudflare logs/Staging/生产。
- 无业务代码、DDL/DML、Secrets/bindings、部署/merge变更。

## 下一步
核验APP ACK分批选择、Worker响应字段与APP本地成功标记关系；DEV-A2本体可读后确认Retrofit DTO、每批token集合、ACK-after-commit和hash canonicalization，再冻结三接口统一POST规范。
