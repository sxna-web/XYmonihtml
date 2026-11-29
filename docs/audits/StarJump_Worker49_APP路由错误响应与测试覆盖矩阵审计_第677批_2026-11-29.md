# 第677批｜Worker49 APP Groups / ACK / Links 路由错误响应与测试覆盖矩阵审计

- 日期：2026-11-29
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- 测试文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
- 测试文件 Git blob：`b87490c30fde9a30f12a987f99346937de4ad839`
- 性质：只读静态测试覆盖审计；无业务代码修改。

## 1. 当前路由与已覆盖测试

| 路径 | 当前路由方法 | 已有测试覆盖 | 主要缺口 |
|---|---|---|---|
| `/api/app/groups` | GET | FREE-only V2快照、generation、tombstone、schema版本、token scope/完整性等 | POST Body路由不存在；错误方法响应无专测；Content-Type边界无专测 |
| `/api/app/groups/ack` | POST | ACK业务JSON数组、FREE-only ACK、跨管理员拒绝、提前ACK拒绝、generation与幂等相关状态 | device_id/token仍在query；body身份字段迁移无测；Content-Type缺失/错误无专测 |
| `/api/app/links` | GET | 多管理员token与单管理员隔离等业务授权 | POST Body路由不存在；错误方法响应无专测；Content-Type边界无专测 |

测试辅助函数 `call()` 对所有非 GET/DELETE 请求固定添加 `Content-Type: application/json`，因此现有 handler tests 本身无法覆盖“缺失 Content-Type”；需通过原生 Request 构造专门的 entrypoint tests。

## 2. 已有保护测试（确认存在）

- Groups V2：FREE-only设备、管理员目录分离、generation、tombstone。
- Groups V2：显式不支持 schema version 返回 400。
- ACK：FREE-only scope、跨管理员 ACK 拒绝、delete_after未到拒绝、未应用generation拒绝、应用generation超过服务端拒绝。
- Links：完整 token 集与单管理员 token隔离；单 token不得看到其他管理员链接。
- CORS：存在允许/拒绝预检测试，但当前已见预检样例使用后台用户路径，不是 APP groups/links/ack 路径。
- 未发现针对这三个 APP path 的错误 HTTP method 返回 405/Allow 测试。
- 未发现 APP groups/links/ack 对缺失 Content-Type、错误 Content-Type、charset形式的专门测试。

## 3. 迁移后必须新增的测试矩阵

### Router / method
1. POST groups → 命中新 POST handler；GET groups → 旧 GET handler。
2. POST links → 命中新 POST handler；GET links → 旧 GET handler。
3. ACK POST → 新 body身份解析；其他方法 → 405并带正确 Allow。
4. 不支持方法不得执行 D1业务查询/写入；OPTIONS仍按CORS预检流程处理。
5. 新 POST 请求即使 query 携带 device_id/token，也不得作为 body 缺失时的 fallback。

### JSON media type / body parser
1. `application/json` 接受。
2. `application/json; charset=utf-8` 接受。
3. 缺失 Content-Type 拒绝。
4. `text/plain`、`application/x-www-form-urlencoded` 拒绝。
5. 超过32KiB、非法UTF-8、非法JSON、数组/标量根节点拒绝。
6. 对旧有其他 JSON API，确认 readJson 默认行为未被全局收紧。

### Credential/body validation
1. body缺少device_id、token数组为空/超100/重复token/无效token格式。
2. FREE-only groups可用空token数组，但仅由服务端FREE grant授予范围。
3. Groups V2要求完整 entitlement token set；不允许部分快照。
4. ACK可携带过期token用于既有墓碑ACK scope，但不得恢复读取权限。
5. Links至少一个有效token匹配即可，只返回对应管理员links；不能套用Groups完整token-set语义，也不能自动把FREE grant扩展成Links权限。
6. URL query与body同时出现冲突身份时，新POST只按body解析；禁止合并。

### Security / observability
1. 测试请求日志、异常日志、审计上下文不记录token原文或完整URL query。
2. 错误响应不得回显token、卡密或内部SQL信息。
3. 跨管理员、跨设备、过期授权、重复授权边界均无越权和部分提交。

## 4. 重要实现约束

- 不得只改 Handler：必须同步修改 router、Handler、测试。
- 不得只改 Groups/ACK 而漏掉 Links token query consumer。
- 不得把 ACK过期token授权范围与 Groups读取授权混为一谈。
- 不得把 Links至少一个token匹配语义改成Groups完整token-set。
- 不得全局改变 readJson 默认Content-Type行为；应由新 POST 路由启用严格模式。
- 不得在 DEV-A2本体不可读时单边冻结APP请求DTO或hash canonicalization。
- 不新增自定义凭证Header；现有CORS已允许POST和Content-Type。

## 5. CI与验证状态

GitHub Actions最近可核验运行仍为：
- Run #284 / `46263415153`：SUCCESS，head `548c250f826c6bf371304a006e1fc87a6ee341af`。
- Run #283 / `46263381625`：FAILURE，旧测试期待重复FREE grant再次INSERT；被#284后续成功运行覆盖。
- 本批未触发新CI，也未本地运行Node测试；测试覆盖结论来自静态读取测试文件，不是测试执行结果。

## 6. 本批边界

- 已读取 Worker49 当前 `Worker.js` 与 `worker-handler.integration.test.mjs`。
- 未修改 Worker/APP业务代码、DDL、workflow、Secrets/bindings。
- 未取得DEV-A2 ZIP/PATCH本体；APP真实DTO、Room事务、hash canonicalization、ACK-after-commit仍未核验。
- 未执行Android Gradle/Room instrumentation/真机、真实D1、Cloudflare Worker runtime、Cloudflare日志、Staging/生产E2E；未部署、merge或执行DDL/DML。

## 7. 下一步

继续检查 Worker49 APP groups/links/ACK Handler 的输入校验、query token解析和日志脱敏细节，形成逐函数迁移清单；DEV-A2源码可读后再冻结双端DTO与兼容窗口。当前仍不单边修改transport。
