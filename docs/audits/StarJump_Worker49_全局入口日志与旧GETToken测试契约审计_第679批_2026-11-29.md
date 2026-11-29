# 第679批｜Worker49 全局请求入口、日志路径与旧 GET Token 测试契约审计

- 日期：2026-11-29
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- 源码：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
- 测试：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
- 性质：只读静态审计；未修改业务代码。

## 1. 全局入口和日志检查

检查了Worker文件中：
- `req.url`、`new URL(req.url)`、URL序列化/完整URL相关使用；
- `console.log/error/warn`；
- 全局 `fetch(req, env)` 路由入口和catch错误处理；
- APP Groups/ACK/Links路由分发。

当前可见结果：
- 全文件没有 `console.log`。
- `console.error` 三处：审计写入失败仅记录requestId/action；节点同步汇总审计失败记录requestId与截短错误消息；全局诊断日志记录requestId与错误类型。
- `console.warn` 一处：仅记录密码hash迭代数超过平台上限。
- `req.url` 的两处使用：订阅转换功能读取 `new URL(req.url).origin` 生成短链；全局入口 `new URL(req.url)` 解析请求路由。未发现把完整URL、query string或APP token写入console日志。
- 全局catch不会把堆栈回显；诊断模式只写requestId与错误类型，响应统一返回通用错误。
- APP三个当前路由分别按GET Groups、POST ACK、GET Links分发；本批没有发现新的APP token日志泄露路径。

边界：这只是当前仓库源码静态检查，不能代表Cloudflare边缘访问日志、代理、客户端网络日志或外部APM的实际配置；query bearer token仍可能被这些系统记录。

## 2. 测试辅助函数与旧GET契约

测试辅助函数 `call(db,...)`：
- 统一构造 `https://worker.test + path`；
- 所有请求默认都设置 `Content-Type: application/json`；
- GET/DELETE不附body，其他方法JSON.stringify(body)。
因此它不能模拟缺失Content-Type请求；此前第677批指出应增加原生Request入口测试，本批复核确认该缺口仍在。

当前APP测试明确以旧GET query方式构造：
- Groups：`/api/app/groups?device_id=...&token=...`，包括schema_version=2和legacy路径；
- Links：`/api/app/links?device_id=...&token=...`；
- ACK：`/api/app/groups/ack?device_id=...&token=...`，ACK业务字段仍在JSON body。
部分测试只传device_id、不传token，用于验证缺失凭证、FREE-only、schema错误等边界。
测试源码没有使用 `URLSearchParams.append("token",...)` 字面形式，而是以 `URLSearchParams({device_id, token})`、`URLSearchParams({device_id, schema_version})` 等方式组装查询参数。

这些测试是在验证当前旧GET协议，不应直接删除或改写为新POST测试。迁移后应保留旧GET兼容测试，并另增新POST专用测试，明确二者不混用。

## 3. 新POST与旧GET隔离规则

新POST（Groups、Links、ACK）必须：
1. 只从JSON body读取device_id/token数组；
2. 即使query中存在device_id/token，也不得fallback、合并或覆盖body值；
3. body缺少凭证时必须按缺失处理，不能从query补齐；
4. body与query身份冲突时只采用body并按body授权验证；
5. 日志只记录requestId、路由模板、错误码和非敏感计数，不记录body/token/query；
6. 严格Content-Type、JSON根对象、UTF-8与body字节上限检查；
7. 保留四种不同授权语义：Groups legacy至少一个匹配；Groups V2完整token set；ACK历史/过期token仅用于墓碑ACK；Links至少一个当前有效token且不读取FREE grants。

旧GET：
- 在DEV-A2源码与实际版本兼容窗口未核实前，不擅自删除或收紧。
- 继续保留已有query token测试，作为旧客户端兼容基线。
- 新POST不得以“兼容旧客户端”为由接受query fallback。

## 4. 测试迁移矩阵补充

### 旧GET回归
- Groups legacy token query单管理员隔离；
- Groups V2完整token set、缺失/无效token拒绝；
- Links至少一个有效token匹配与跨管理员隔离；
- ACK历史/过期token仅墓碑scope；
- FREE-only无token Groups场景；
- 缺失token与非法schema拒绝。

### 新POST新增
- body token有效；query无token；
- body缺token、query有token → 必须拒绝；
- body/query device_id冲突 → 只按body；
- body/query token冲突 → 只按body；
- query中放置额外管理员token不得扩展body授权范围；
- body token数组超过100，即使大量重复也拒绝；
- 原始device_id超长不得截断接受；
- 缺失/错误Content-Type、错误charset、无效UTF-8、非对象JSON、超32KiB请求体拒绝；
- 原生Request入口测试覆盖缺失Content-Type；
- 日志输出不得包含token原文、卡密、完整URL query或请求body。

### 路由与方法
- Groups/Links/ACK错误method返回405及Allow（如实施该设计）；
- OPTIONS预检仍通过；
- 新POST path method分流无歧义；
- 新POST不得进入旧GET handler或兼容fallback。

## 5. 与DEV-A2源码的关系

当前APP实施报告仍描述：
- Groups V2使用GET `/api/app/groups?schema_version=2`；
- 请求携带本设备所有本地有效卡密token；
- ACK的字段/流程按既有实现发送。
但DEV-A2 ZIP/PATCH本体尚无可读内容，不能据实施报告推断实际Retrofit/OkHttp接口、DTO、日志拦截器、URL编码方式或hash canonicalization。
因此旧GET兼容窗口长度、APP升级策略与新POST字段命名仍待读取DEV-A2源码后冻结。

## 6. 结论与风险

- 未发现Worker全局console日志主动输出完整请求URL或APP bearer token。
- 已确认测试辅助函数统一设置Content-Type，无法覆盖缺失Content-Type；新增原生Request入口测试是必要项。
- 现有APP Handler测试明确依赖旧GET query token协议。迁移时应保留旧GET回归，新增独立POST用例，不可用新POST替换掉旧兼容测试。
- query凭证在外部边缘/代理/客户端日志中的暴露风险仍未被本次静态审计排除。
- 本批不冻结双端POST DTO，不修改Worker transport。

## 7. 验证边界

- 静态读取Worker49完整Worker.js、integration test文件、APP DEV-A2实施报告与第678批会话/报告。
- 未运行Node integration、node --check或新CI；未查看Cloudflare实际访问日志/APM配置。
- DEV-A2 ZIP/PATCH本体仍无可读证据；不要求用户重复上传，不推断用户从未上传。
- 未执行Android Gradle、Room instrumentation、真机、真实D1、Worker runtime、Staging/生产E2E；未部署、merge、DDL/DML、改Secrets/bindings。

## 8. 下一步

1. 继续核验Worker49测试文件中ACK body字段与query身份字段的边界，形成迁移测试分层表。
2. DEV-A2本体可读后，检查Retrofit/OkHttp实际调用、token拼URL、日志拦截器、ACK提交时机和hash canonicalization。
3. 冻结双端POST DTO与旧GET兼容窗口后，才实施router、handler、Content-Type、405/Allow和测试辅助函数调整。
