# 第680批｜Worker49 ACK Body/Query 字段边界与迁移测试分层审计

- 日期：2026-11-29
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- 源码：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
- 测试：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
- APP参考：`docs/app/versions/6.00.50/APP_动态分组A+B_DEV-A2_APP动态同步主链路实施记录_2026-11-29.md`
- 性质：只读静态审计；未修改业务代码。

## 1. 当前 ACK 请求的准确边界

当前路由：
- `POST /api/app/groups/ack`

当前 URL Query：
- `device_id`：设备标识。
- 重复 `token`：设备绑定的 entitlement bearer token，可有多枚。
- 当前 ACK 路径不要求 query `schema_version`。

当前 JSON Body：
- `schema_version`：当前通过 `Number(value) === 2` 校验。
- `applied_generations`：可选数组，最多100项；每项为 `admin_user_id/generation/snapshot_hash`。
- `acks`：可选数组，最多100项；每项为 `event_id/generation/result_hash`。
- 两数组至少一项非空；不允许同一管理员在一次请求重复提交applied progress，不允许同一请求重复event_id。

因此本次迁移的身份字段边界应是：
- 从Query迁入Body：`device_id`、完整的`entitlement_tokens`数组。
- 保留原有Body业务字段：`schema_version`、`applied_generations`、`acks`。
- 新POST不得从Query读取或补齐上述身份字段；即使Query有值也必须忽略，缺失Body身份必须拒绝。
- 字段名建议统一为 `entitlement_tokens`，但在APP源码本体可读、双端评审完成前仅为候选命名，不视为冻结规范。

## 2. 当前 ACK 身份授权语义

Handler先按 `device_id` 查询该设备历史所有 `app_entitlements`，逐条用 `verifyEntToken(entitlement.id, device_id, token)` 验证所提供token。匹配成功的entitlement对应管理员进入ACK scope。

然后查询该设备所有 `app_free_grants`，其管理员也加入ACK scope。最后仅保留合法管理员ID并排序。

重要边界：
- ACK验证不要求entitlement仍处于active；当前测试明确覆盖expired entitlement token仍可用于ACK已应用的tombstone。
- 过期/已purged entitlement token只证明原设备的历史ACK scope，不恢复Groups节点读取权，不恢复CARD订阅权限。
- FREE grant可在无CARD token时形成对应管理员ACK scope；FREE-only ACK并不需要伪造entitlement token。
- 只允许ACK设备自身对应的管理员scope；跨管理员event返回403。
- token不完整的规则不能从Groups V2照搬到ACK：ACK按实际提交的管理员范围确认，不要求设备全部entitlement token一次性齐全。

## 3. ACK Body业务字段与服务端约束

### applied_generations
- 最多100项。
- 管理员必须在设备ACK scope中。
- 同一请求管理员不能重复。
- generation必须是安全整数、>=0、不能超过当前服务端目录generation。
- 不得回退设备已应用generation。
- snapshot_hash要求64位十六进制SHA-256格式；当前Worker只验证格式并存储，不重算客户端快照。
- applied state通过同一个D1 batch写入。

### acks
- 最多100项。
- event_id必须符合validId。
- 同一请求event_id不能重复。
- generation必须是安全整数且>=1。
- result_hash要求64位十六进制SHA-256格式；当前Worker只验证格式并存储，不重算客户端结果。
- event必须存在、属于ACK scope、类型必须是tombstone、generation必须精确匹配。
- 服务端delete_after未到达时返回409。
- 设备必须已将对应管理员applied_generation推进到event generation。
- event ACK与applied state在同一D1 batch；INSERT OR IGNORE保证event ACK幂等。
- batch assertion失败返回409 ACK_STATE_CHANGED，不应报告部分ACK成功。

### 当前输入处理上的严格性差距
- `schema_version`使用Number coercion，字符串"2"也会通过；新POST建议要求JSON number 2。
- `applied_generations`或`acks`若存在但不是数组，当前代码会静默按空数组处理；新POST建议对“字段存在但类型错误”直接400。
- `device_id`当前先trim/截断后校验；新POST应校验原始字符串。
- token数量当前Set去重后才检查；新POST先限制原始数组<=100，再逐项校验完整token格式，再按冻结策略去重/拒绝重复。
- ACK现有readJson允许缺失Content-Type（有Content-Type但不是application/json时拒绝）；新POST应启用严格Content-Type。
- 当前ACK路由只注册POST；错误method走通用404，没有专门405/Allow。

## 4. 候选新 POST DTO（待APP源码可读后冻结）

以下仅为字段边界建议，不是已冻结API契约：

```json
{
  "schema_version": 2,
  "device_id": "device-identifier",
  "entitlement_tokens": ["<device-bound-token>"],
  "applied_generations": [
    {
      "admin_user_id": "admin-id",
      "generation": 12,
      "snapshot_hash": "<64-hex-sha256>"
    }
  ],
  "acks": [
    {
      "event_id": "event-id",
      "generation": 12,
      "result_hash": "<64-hex-sha256>"
    }
  ]
}
```

约定：
- FREE-only设备可以传空 `entitlement_tokens: []`，服务端从device_id查询FREE grants建立scope。
- 过期/已purged entitlement token可用于历史ACK scope验证，但不能用于Groups/Links读权限。
- `applied_generations`、`acks`至少一个非空；可选择两字段均必须出现且类型为数组（允许空数组），以消除当前静默吞掉类型错误的行为。
- 数组各自最多100项，body总大小仍受32KiB限制。
- 不允许通过query传入device_id/token；body缺失或非法必须失败，即使query有值也不能fallback。
- 如果body与query同名字段冲突，只使用body，不合并、不覆盖。
- 禁止日志输出body、token、卡密、完整URL query。

## 5. ACK 专项测试分层

### A. 旧GET兼容测试（保留）
1. device_id/token仍从query读取。
2. ACK业务数组仍从JSON body读取。
3. 历史/过期device-bound entitlement token可ACK已应用且delete_after到达的tombstone。
4. FREE-only grant可形成scope。
5. 无授权scope、跨管理员event拒绝。
6. deadline未到、applied generation不足、服务端generation边界失败。
7. applied与event ACK在同一batch；batch失败无部分写入；event ACK幂等。

### B. 新POST body测试（新增）
1. body有device_id/token、query为空 → 按body验证并可成功。
2. body缺device_id但query有device_id → 400，不fallback。
3. body缺token但query有token，且非FREE-only → 403/400，不能读取query补齐。
4. body/query device_id冲突 → 仅按body身份查询。
5. body/query token冲突 → 仅按body token建立scope；query额外token不得扩展管理员范围。
6. FREE-only body空token数组 + 有FREE grant → 可提交对应scope ACK。
7. expired entitlement body token → 仅允许ACK历史tombstone；不得恢复Groups/Links读权限。
8. 超过100个原始token（包括重复项）拒绝；非法token长度/字符/空项拒绝。
9. device_id原始长度/字符边界严格校验，超长不得截断接受。
10. schema_version必须是number 2；字符串"2"拒绝。
11. applied_generations/acks存在但不是数组时拒绝；各自>100拒绝；两者均空拒绝。
12. 重复admin progress、重复event_id、错误hash、错误generation分别拒绝。
13. 缺失/错误Content-Type、UTF-8、JSON根类型、32KiB限制覆盖。
14. query token不能被日志或错误响应回显。

### C. 原生Request测试辅助能力
现有测试helper `call()`默认给所有请求设置application/json Content-Type，不能模拟缺失Content-Type。应增加一个不自动注入Content-Type的原生Request helper；不要改变现有helper默认行为，以免影响大量旧测试。

### D. Groups/Links相邻接口隔离
- Groups V2仍要求完整entitlement token set；不能用ACK的部分scope规则。
- Links仍要求至少一个有效token匹配，不读取FREE grants。
- ACK允许过期token的墓碑scope不能扩散到Groups或Links。

## 6. APP端尚待源码核验事项

DEV-A2实施记录只描述设计/实现步骤：
- APP在Room事务成功提交完整目录后发送generation ACK；
- tombstone本地清理由WorkManager延迟任务执行；
- 清理后ACK可重试；
- APP仅在服务端ACK成功后标记本地ACK；
- ACK分批，每批最多100条。

但DEV-A2 ZIP/PATCH本体尚不可读，以上仍不能替代Kotlin实际源码、Room事务代码、Retrofit接口定义和运行日志。需要确认：
1. ACK请求当前是否实际把device_id/token放在query；
2. 多批ACK是否每批都携带相同的完整设备token集合，还是仅携带相关管理员token；
3. applied_generations与acks是否可能在同一请求混合发送；
4. ACK-after-commit和本地标记是否严格发生在服务器成功响应后；
5. snapshot_hash/result_hash的canonicalization和固定测试向量；
6. 网络层是否记录完整URL或body。

## 7. 结论

- 当前ACK身份凭证位于Query，ACK业务状态位于JSON Body。
- 新POST应迁入device_id和entitlement_tokens，不改applied_generations/acks的业务结构。
- ACK允许历史/过期token仅用于原设备历史墓碑ACK scope；FREE grants仍可独立授权对应管理员scope。
- ACK不能套用Groups V2完整token set，也不能把ACK过期token权限扩散到Groups/Links。
- DTO字段名和兼容窗口待DEV-A2源码可读后双端冻结；本批不单边修改Worker。

## 8. 验证边界

- 静态读取Worker49 ACK Handler、readJson、verifyEntToken、路由入口、integration tests和DEV-A2实施记录。
- 当前Worker测试存在expired token ACK已应用tombstone用例；本批未运行该测试或全量Node integration。
- 未运行node --check或新CI；未做APP Gradle/Room/真机；未执行真实D1/Worker runtime/Cloudflare日志/Staging/生产。
- 未修改业务代码、DDL/DML、Secrets/bindings；未部署、merge。
- DEV-A2 ZIP/PATCH仍无可读本体证据；不要求用户重复上传。

## 9. 下一步
继续核验ACK批次与APP本地提交状态的对应关系、Worker响应字段是否足以让APP安全标记成功；并在DEV-A2源码可读后核验实际DTO、token数组选择、ACK-after-commit与hash canonicalization。随后再冻结Groups/Links/ACK统一POST Body传输规范。
