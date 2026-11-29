# 第675批｜Worker49 APP POST Body 路由分发缺口审计

- 日期：2026-11-29
- main 开始 HEAD：`66ad27510cb1ddf8904935b68c1f55263f34b554`
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- Worker.js：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
- 性质：只读静态源码与路由分发审计；没有修改 Worker/APP 业务代码。

## 1. 新发现：POST Body 方案还缺路由层接线

直接检查 Worker49 当前主请求分发代码，发现 APP 路由以明确的 pathname + method 条件注册：

| 路由 | 当前注册方法 | 当前 token/device 来源 | POST Body 迁移需要 |
|---|---|---|---|
| `/api/app/groups` | 仅 GET | query | 增加 POST 分支，读取 body |
| `/api/app/groups/ack` | POST | query 中 device_id/token；body 中 ACK 数据 | 保留 POST，改为 body 同时承载身份字段与 ACK 数据 |
| `/api/app/links` | 仅 GET | query | 增加 POST 分支，读取 body |

证据：Worker.js 请求分发区对 groups 使用 `req.method === "GET"`，ACK 使用 `req.method === "POST"`，links 使用 `req.method === "GET"`；三个 Handler 目前分别从 `url.searchParams` 读取 `device_id` 和/或 `token`。

因此第672批提出的 POST groups / POST links 并不是“只改 token 解析即可启用”的现成路由。若只改 Handler 而未改 router，POST groups 与 POST links 根本不会进入对应 Handler。实施时必须同时修改 router、Handler、测试调用 helper 和 CORS/方法错误路径。

## 2. 必须保持的三种授权语义

1. **Groups V2**：对设备绑定的 entitlement 集执行完整 token-set 校验；漏掉任何一枚仍应 fail closed。FREE-only 设备允许空 token 数组，但管理员 scope 必须来自服务端 FREE grant。
2. **ACK**：授权 scope 来自设备绑定的有效/过期 entitlement token 与既有 FREE grant；过期 token 只用于既有墓碑 ACK 窗口，不恢复 CARD 读取。
3. **Links**：当前按至少一个有效 entitlement token 匹配，按匹配管理员返回 links；不能未经产品确认改成 Groups 的完整 token-set 语义，也不能自动把 FREE grant 作为 Links 授权。

新 POST 必须拒绝或完全忽略 query 中的 token/device_id，不得静默 fallback；旧 GET 兼容窗口应继续保留既有行为，直至 APP 版本调用路径得到核实。

## 3. 路由改造的最小安全顺序（待 DEV-A2 本体可读后双端冻结）

- router 层分别添加 POST groups 与 POST links；ACK 仍 POST。
- 新 POST Handler 从 `readJson(req)` 读取 `device_id`、`entitlement_tokens[]`；ACK 同时读取 `schema_version`、`applied_generations[]`、`acks[]`。
- 统一校验 body 必须为 JSON object、device ID 格式、token 数组类型、最多100枚、单 token 格式/长度、重复项、总字节数；建议新路由强制 `Content-Type: application/json`，旧路由按兼容策略。
- 不允许 body 内 admin/card IDs 扩大授权；管理员 scope 只能由服务端 token / FREE grant 查询推导。
- 不记录 token、完整 URL 或完整 body；错误响应不得回显凭证。
- Groups/Links 的授权差异必须分别测试；ACK 必须继续 Room commit 后提交，服务端 applied generation 与 event ACK 原子批处理逻辑不变。
- 对不支持的方法返回明确 405/Allow（若现有统一错误策略允许）；不得误路由到管理接口。

## 4. 本批验证与边界

- 已读取：根 AGENTS、README、功能基线、开发进度、最新接手卡、工具可靠性方案、第672/673/674批相关报告。
- 已读取 Worker49 当前候选 HEAD 的 Worker.js 与 integration test 文件；静态确认 router 方法约束及 Handler query 读取位置。
- 未执行 Node integration tests / Worker syntax / 新 CI；未修改代码。
- 未下载/解压 DEV-A2 ZIP/PATCH；DEV-A2 本体仍不可读，故不能核验 APP 实际网络调用或冻结双端请求 DTO。
- 未执行 Android Gradle、Room instrumentation、真机、真实 D1、Worker runtime、Cloudflare 日志、Staging/生产 E2E。
- 未执行 DDL/DML、Secrets/bindings 修改、部署或 PR merge。

## 5. 下一步

唯一优先任务仍是取得 DEV-A2 源码本体的可读证据；可读后先核验 ZIP/PATCH 身份，再逐项对照 APP 网络层 DTO/请求方法/重试/日志，随后一次性冻结 Groups、ACK、Links 双端 POST Body 协议与旧 GET 兼容窗口。当前不单边修改 Worker。
