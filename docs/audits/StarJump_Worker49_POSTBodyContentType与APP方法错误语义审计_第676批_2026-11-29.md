# 第676批｜Worker49 新 POST 接口 JSON Content-Type 与方法错误语义审计

- 日期：2026-11-29
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- 性质：只读静态审计；无业务代码修改。

## 1. 新增核对点：readJson 允许缺失 Content-Type

Worker49 当前共享 `readJson(req)` 的行为：
- 若 Content-Type 存在且不是 `application/json`，拒绝。
- 若 Content-Type 缺失（空字符串），不会拒绝；继续读取并解析 JSON。
- 对 Content-Length 与流式实际字节均执行 32 KiB 限制。
- 使用 fatal UTF-8 解码；拒绝非法 JSON 与非 plain-object JSON。
- 不会自动要求调用方显式声明 JSON 媒体类型。

因此此前“新 POST 建议强制 application/json”必须落实为显式选项/专用校验，不能仅调用当前 readJson 就认为已强制。建议增加向后兼容参数，例如 `readJson(req, { requireJsonContentType: true })`，仅新 POST groups、POST links 和迁移后的 ACK 启用；旧 POST 端点保持既有行为，避免全局收紧造成无关接口回归。缺失、大小写异常、带 charset、错误媒体类型应有明确测试向量。

## 2. CORS 已允许 POST 与 Content-Type

当前 `corsHeaders` 在允许 Origin 时声明：
- methods：GET,POST,PUT,PATCH,DELETE,OPTIONS
- headers：Content-Type,Authorization,X-Request-Id,X-Effective-User,Idempotency-Key

所以 JSON POST 所需的 Content-Type 已在 CORS allow headers 中，无需为了 token body 增加自定义凭证 Header。实际 APP 原生客户端不受浏览器 CORS 约束；仍应保留 Origin 校验现有语义。

## 3. APP 路由错误方法当前落入 404

当前 APP 专用路由按 pathname + method 精确匹配。若 pathname 存在但 method 不匹配（例如 POST groups 尚未接线、PUT links），不会进入目标 Handler，最终走通用 `接口不存在` 404；当前未发现对这几个 APP 路由返回 405 + Allow 的专门处理。

迁移期间应明确：
- 旧 GET groups/links 继续命中旧 Handler；
- 新 POST groups/links 命中新 POST Handler；
- ACK POST 迁移前后都只有 POST，但请求体 schema 需要兼容策略；
- 不支持方法返回可预测错误（推荐 405 + Allow），且不能回退到 GET query token 逻辑；
- OPTIONS 预检仍由既有 CORS 机制处理，不应误触发业务授权。

## 4. 推荐的最小兼容实现（待 DEV-A2 源码可读后冻结）

1. 不改变共享 readJson 默认行为；增加可选的严格 Content-Type 模式，避免影响其他已有 JSON API。
2. 对新 POST groups/links/ACK 请求，要求 `Content-Type: application/json`，接受可选 charset 参数。
3. router 明确列出每个 APP path 的允许方法；方法不匹配返回 405 和 Allow。
4. 新 POST token 只从 body 读取；即使 query 同时存在 token/device_id，也不得 fallback 或合并。
5. 旧 GET groups/links 在约定兼容期继续使用原 query 解析器；迁移期监控不得记录 query token。
6. 为每个端点增加缺失/错误 Content-Type、错误方法、超限 body、缺失/重复/过量 token、query fallback 禁止、跨管理员隔离测试。

## 5. 本批验证边界

- 读取 Worker49 `Worker.js` 的 `readJson`、CORS helpers、APP router 与通用 404 fallback。
- 这是静态代码路径核对；没有运行 Node integration、syntax 或 GitHub Actions。
- 未修改 Worker/APP 业务代码、DDL、workflow、Secrets/bindings。
- 未取得 DEV-A2 ZIP/PATCH 本体；APP 请求实际 DTO 和兼容窗口仍未核实。
- 未执行 Android Gradle/Room/真机、真实 D1、Worker runtime、Cloudflare 日志、Staging/生产 E2E；未部署、merge 或执行 DDL/DML。

## 6. 下一步

DEV-A2 可读后，先核验 APP 实际网络层与 Room 同步闭环，再冻结双端协议。届时按本报告将严格 JSON media type 设为新 POST 专用选项，保留旧接口兼容，增加明确的 405/Allow 与 query fallback 禁止测试。当前不单边改 Worker。
