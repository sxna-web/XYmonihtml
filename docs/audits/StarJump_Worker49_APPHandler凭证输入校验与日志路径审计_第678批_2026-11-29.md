# 第678批｜Worker49 APP Handler 凭证输入校验、授权语义与日志路径审计

- 日期：2026-11-29
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- 源码：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
- 性质：只读静态审计；未修改业务代码。

## 1. 四个 Handler 当前凭证读取方式

以下函数均从 URL query 读取 `device_id` 与重复 `token` 参数：
- `appGroupsForDevice`
- `appGroupsForDeviceV2`
- `appGroupsAckForDevice`
- `appLinksForDevice`

共同模式：
- `device_id = s(query value, 80)`
- token 列表为 `getAll("token") → s(value, 200) → filter(Boolean) → Set去重`
- token数量限制在去重后检查是否超过100。
- 生成token的 `entToken()` 使用HMAC-SHA256后Base64URL无填充编码，当前生成值为43个ASCII字符。

## 2. 本批发现的输入校验问题

### H1｜device_id 截断后校验（应修正）

当前先调用 `s(raw, 80)`，再用 `^[A-Za-z0-9_-]{8,80}$` 校验。由于 `s()` 会 trim 并 slice，原始值超过80字符时，后缀可能被静默丢弃；若前80字符符合格式，仍会按截断后的设备ID查询。

影响：
- 输入规范不严格，原始无效标识可能被规范化为另一个有效标识。
- 对新POST Body同样不能照搬 `s(body.device_id,80)` 后直接验证。

建议：
- 先读取原始值，不做截断；
- 要求原始值本身为字符串，长度8-80，且完整匹配允许字符；
- 不允许 trim 后才合法或截断后才合法；
- GET旧兼容路径是否立即收紧需评估历史客户端兼容；新POST必须严格。

### H2｜token数量在去重后才限制（应修正）

当前先对 query token 执行映射、过滤、Set去重，再检查唯一token数是否大于100。大量重复token因此不计入数量限制。

影响：
- 数量上限没有约束原始参数个数，URL解析和数组处理仍需处理大量重复参数。
- POST Body迁移后若保留相同顺序，也会出现同样问题。

建议：
1. 先检查原始token项数量 <=100；
2. 每项必须是字符串且满足完整token格式；
3. 再进行去重，允许重复项幂等处理或明确拒绝重复项，需双端统一；
4. 对空项、空白项、超长项返回400，不要静默过滤；
5. 生成端当前HMAC-SHA256 Base64URL无填充值为43字符；新POST可要求 `^[A-Za-z0-9_-]{43}$`，旧GET兼容策略另行评估。

## 3. 必须保留的授权语义（不可统一成一套）

| Handler | 当前授权行为 | 迁移要求 |
|---|---|---|
| Groups legacy（未指定schema_version=2） | 至少一个token匹配即可；只返回匹配授权范围 | 旧GET兼容期保留 |
| Groups V2 | 对设备全部 entitlement rows 验证完整token集合；任何一项缺失/无效均拒绝完整快照 | POST Groups必须保持完整集合语义；FREE-only无entitlement可空token数组，但管理员scope来自FREE grant |
| ACK | 对设备历史entitlement rows验证token，含过期/已purged授权，用于既有墓碑ACK范围；再合并FREE grants | 迁移到body后保留历史token ACK scope，不得因此恢复Groups读取权限 |
| Links | 只接受有效且未过期的entitlement；至少一个token匹配即可；不读取FREE grants | POST Links保持至少一个有效token语义，不套用Groups完整集合规则，也不自动开放FREE-only Links |

ACK body目前已包含 `schema_version/applied_generations/acks`，但 `device_id/token` 仍在query。未来身份字段迁入body时，必须把它们纳入同一个请求体校验流程，并保留过期token只用于墓碑ACK的边界。

## 4. 日志与敏感信息路径

- 本次检查四个Handler与Worker入口附近代码，未发现这些Handler主动记录 `req.url`、query token或token原文。
- 已见通用诊断日志使用 requestId、错误类型或截短错误消息，不直接输出请求URL。
- 这不等于URL query凭证没有暴露风险：请求URL可能进入客户端网络日志、代理/边缘访问日志、错误追踪或用户截图；把bearer token放在query本身仍不理想。
- 新POST应只从body读取凭证；日志统一记录requestId、路径模板、错误码和数量/长度等非敏感元数据，严禁记录body、token、卡密或完整query。
- 新POST即使query中同时存在device_id/token，也不得fallback、合并或覆盖body身份。

## 5. 新POST迁移逐函数清单

### Groups V2 POST
- 严格application/json（允许charset=utf-8）。
- 原始device_id严格长度/字符校验。
- token数组原始数量先限制100；单项按完整43字符Base64URL校验；再去重/重复策略冻结。
- 完整entitlement token set校验，不返回部分管理员快照。
- FREE-only可空token数组；FREE grants仍由服务端读取。
- 不得把无授权403当成功空快照。

### ACK POST
- 从body读取device_id、entitlement_tokens、schema_version、applied_generations、acks。
- token数组边界与Groups一致，但授权匹配范围允许历史/过期entitlement。
- FREE grant仍可形成ACK scope。
- 保持ACK applied state与event ACK原子batch、delete_after与generation门槛。
- 过期token不得用于读取Groups/Links。

### Links POST
- 从body读取device_id、entitlement_tokens。
- 至少一个当前有效token匹配即可；返回范围仅限匹配管理员。
- 不读取FREE grants，不改变FREE-only Links既有拒绝语义。
- 保留多管理员单token隔离。

### 旧GET兼容
- 旧GET Groups与Links继续使用现有query解析逻辑，直到兼容窗口由APP源码与版本基线核实后冻结。
- 新POST不允许query fallback。
- 若要收紧旧GET参数长度/数量，应先增加兼容性测试，不能直接破坏已发布客户端。

## 6. 验收测试新增项

1. device_id 原始长度7/8/80/81边界；80字符后追加字符必须拒绝，不得被截断接受。
2. device_id 前后空白、非法字符、非字符串body值拒绝。
3. 100个token通过；101个原始token拒绝，即使全部重复也拒绝。
4. 43字符有效格式、42/44字符、空字符串、空白、非Base64URL字符、非字符串token拒绝。
5. 重复token的行为在Groups/ACK/Links一致并固定。
6. body缺token但query有token：新POST必须拒绝，不fallback。
7. body与query身份冲突：新POST只按body处理；不合并。
8. Groups V2完整token集合、FREE-only空数组、过期entitlement proof语义不变。
9. ACK历史/过期token可在墓碑范围ACK；不能恢复Groups读取。
10. Links至少一个有效token可用；无效/过期token与FREE-only仍拒绝。
11. 日志断言不含原始token、卡密、完整URL query或请求body。

## 7. 验证边界

- 静态读取Worker49四个Handler、token生成/验证辅助函数、requestId与通用错误日志路径。
- 未运行Node integration、syntax或新CI；没有真实请求日志可检查。
- 未修改Worker/APP业务代码、DDL、workflow、Secrets/bindings。
- DEV-A2 ZIP/PATCH仍无可读本体证据；APP真实DTO、Room原子提交、hash canonicalization与ACK-after-commit仍未核验。
- 未执行Android Gradle/Room instrumentation/真机、真实D1、Worker runtime、Cloudflare访问日志、Staging/生产E2E；未部署、merge或执行DDL/DML。

## 8. 下一步

优先检查Worker49的全局请求入口与日志/错误处理是否存在其他路径记录完整URL，及APP token query参数是否被任何测试夹具/文档固定。DEV-A2可读后再冻结POST body字段名、旧GET兼容窗口和重复token策略。当前不单边修改transport。
