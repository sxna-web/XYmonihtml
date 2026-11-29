# 第672批｜Worker49 APP Token 查询入口全量盘点与 POST Body 可行性复核

- 日期：2026-11-29
- 仓库：`sxna-web/XYmonihtml`
- APP 基线：6.00.50 DEV；DEV-A2 二进制当前尚未归档到 main
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- Worker.js blob：`8b91ea34c185c80d855fb9670ed21b3e44ef8d2e`
- Integration test blob：`b87490c30fde9a30f12a987f99346937de4ad839`
- 性质：只读代码盘点与协议可行性评估；没有修改 APP/Worker 业务代码、API、DDL 或部署配置。

## 1. 当前 APP 源码归档状态（按 main 实际目录核对）

main 当前：
- 原始基线 `app/versions/6.00.50/StarJump-6.00.50-source.zip` 存在；Git blob SHA `176f88023962f27c759157f456cb85e0b295b563`。二进制内容接口不返回文本，故本批未重新计算其 SHA-256。
- DEV-A1 目录存在 ZIP 和 PATCH：
  - ZIP：2,414,756 bytes；Git blob `12df40ec80be5ab7e9e8ff0f93550380fda25508`
  - PATCH：42,956 bytes；Git blob `da8af5212b0f55e1756fa25179eece5bc474f65c`
- DEV-A2 目录目前只有 README（blob `ff986ab188b8a2ce9fc77e5bca6c90f2ffb48410`）；目标 ZIP 和 PATCH 两个确切路径均返回 404。
- DEV-A2 README 中的 2,432,258 bytes / SHA-256 `5c3decb10525091c634d3fc6a6c677c708e4c7e34f8e1e674ce97cbb78735d13` 与 136,676 bytes / SHA-256 `eb8f95a1919c1815347ae808d207153a5a37800635bd7466f51686801a185868` 是待归档文件的预期身份，不是当前 GitHub 已存文件证据。
- 进一步检查 GitHub Releases：当前没有 Release 资产；Issues 搜索没有 DEV-A2 目标文件或 SHA 命中。

**纠正状态：** 原始 6.00.50 ZIP 已上传；DEV-A1 ZIP/PATCH 已上传；DEV-A2 ZIP/PATCH 仍未上传到 main。不得把历史实施记录中“本地已生成、等待上传”的产物写成 GitHub 已归档。也不据此断言用户从未上传或要求用户重复上传。

## 2. Worker49 中所有 entitlement token URL query 读取入口

在候选 HEAD `548c250f826c6bf371304a006e1fc87a6ee341af` 的 Worker.js 全文检索 `searchParams.getAll("token")`，共发现 4 个代码入口：

| 函数 | 路由/分支 | 用途 | 当前 token 来源 |
|---|---|---|---|
| `appLinksForDevice` | GET `/api/app/links` | 按设备授权范围返回购买/入口链接 | URL query |
| `appGroupsForDeviceV2` | GET `/api/app/groups?schema_version=2` | 动态目录 V2 完整快照 | URL query |
| `appGroupsForDevice` | GET `/api/app/groups`（未传 schema_version 的旧分支） | 旧版分组读取兼容路径 | URL query |
| `appGroupsAckForDevice` | POST `/api/app/groups/ack` | generation 进度与 tombstone ACK | URL query；ACK 数据本身在 JSON body |

因此第671批只把 groups V2 / ACK 作为重点描述是不完整的。后续安全迁移必须对照这 4 个入口，避免新 APP 虽然把 groups V2/ACK 移出 URL，却继续在 links 或兼容分支上暴露同一类凭证。

本批未找到 Worker 应用层把完整 `request.url`、query token 或完整请求体写入 console log 的代码；当前 request ID 只取 `X-Request-Id` 或随机生成。**这不代表 Cloudflare/边缘访问日志不会记录 URL**；本批没有 Cloudflare 账户日志访问权限，不能断言真实日志是否记录了 query，也不能声称已经发生泄露。

## 3. POST JSON Body 在当前 Worker 约束下可行

源码事实：
- `entToken()` 以 HMAC-SHA256 生成 32-byte 签名，再以无 padding Base64URL 编码，当前 token 长度固定为 43 个 ASCII 字符。
- entitlement token 集最大 100 枚。
- `MAX_BODY = 32 * 1024`（32 KiB）。
- `readJson()` 不只检查 Content-Length，还逐块读取并累计实际字节数，超限取消读取并拒绝；UTF-8 解码后再次校验字节数。
- CORS 当前已允许 `POST` 方法，并允许 `Content-Type` 请求头；使用 `application/json` 不需要新建自定义认证 Header。

按当前 token 格式估算，100 枚 token 原始字符约 4.3 KiB，加上 JSON 字段与设备 ID 后仍明显低于 32 KiB。新协议仍须在服务端限制数组最多 100 项、单 token 长度/字符集、重复项、空值和总请求体大小；不能只依赖客户端校验。未来 token 格式若变化，需重新核对 body 上限。

**结论：** POST JSON Body 是当前约束下更简单且可行的候选方案；Header 方案不是必需。此结论是可行性评估，不是已冻结协议，也未实施任何路由变更。

## 4. 双端迁移候选矩阵（待 APP 源码可读后冻结）

| 能力 | 新客户端候选请求 | Body 字段 | 兼容策略 |
|---|---|---|---|
| 完整动态目录 | POST `/api/app/groups` | `schema_version=2`、`device_id`、`entitlement_tokens[]` | 保留旧 GET query 入口给旧客户端；新 POST 不接受 query token fallback |
| ACK | POST `/api/app/groups/ack` | 现有 `applied_generations[]`、`acks[]`，增加 `device_id`、`entitlement_tokens[]` | 旧 POST query 入口保留迁移窗口；新客户端全部从 body 读取 |
| 购买/入口链接 | 可新增 POST `/api/app/links` | `device_id`、`entitlement_tokens[]` | 保留旧 GET query 入口，先核实 DEV-A2 是否实际调用该接口 |
| 旧版分组读取 | 不供新客户端调用 | 不新增 V1 body 语义 | 仅按旧客户端兼容策略保留或后续单独退役，不误删新动态目录能力 |

### 必须保持的授权语义
- 服务端从已验证的 entitlement token 与该设备现存 FREE grant 推导管理员 scope；不能信任 body 内客户端提供的 admin/card IDs 扩权。
- 多管理员、多卡授权仍须完整提供设备全部 entitlement tokens；缺失任一有效卡 token，V2 快照必须 fail closed，不能返回部分管理员目录。
- FREE-only 设备允许 `entitlement_tokens=[]`，但仍由服务端按 `device_id + admin_user_id` 查询 FREE grant。device_id 本身不是认证凭证。
- 过期 entitlement token 只允许现有规则范围内的过期目录清理/ACK，不得恢复 CARD 节点读取。
- ACK 仍要求 Room 完整事务提交后才发送；服务端仍按现有 generation、tombstone、delete_after 和设备授权范围验证。
- 新 POST 路由若 URL 中仍包含 `token`，应拒绝或至少明确不读取该参数；不得静默 fallback 到 query，否则客户端误配置仍可能把凭证写入 URL。
- 错误响应、应用日志、诊断事件、审计数据不得记录 token 数组或完整 request body。日志只记录 request ID、路由、结果码、计数和耗时等非凭证元数据。

## 5. 必需回归测试

1. POST groups：多管理员、多卡完整 token 集成功；漏一个 token、错误 token、重复 token、101 枚 token 分别得到确定拒绝/去重行为。
2. FREE-only：空 token 数组仍能依据真实 FREE grant 获得对应管理员目录；无 grant 不能因仅提供 device_id 获得授权。
3. POST groups：完整空目录与 403/503/不完整快照仍区分；不允许把失败响应作为完整零组。
4. POST ACK：body token scope 正确；过期 token 仅能在既有条件下 ACK 已应用墓碑；跨管理员拒绝、提前 ACK 拒绝、幂等重试不变。
5. POST links：响应与旧 GET 的授权 scope/数据一致；不能扩大到设备无权管理员。
6. Body boundary：合法 100-token body 接受；超 32 KiB、非法 UTF-8、非 JSON、token 类型错误拒绝；请求体读取按真实字节计数。
7. 新 POST 请求带 query token 时拒绝或明确不使用 query；新 APP 网络层不得把 entitlement token 拼入 URL、日志或错误字符串。
8. 旧 GET query 兼容测试与新 POST body 测试并存；迁移完成前不破坏旧客户端。
9. 确保 FREE grant、CARD、历史授权、管理员隔离、generation/tombstone/24h cleanup 与 ACK-after-commit 回归均继续通过。

## 6. 本批执行边界

- 已执行：GitHub main/候选分支状态、原始 ZIP 与 DEV-A1/DEV-A2 目录清单、DEV-A2 目标文件路径、Release/Issues 检索、Worker49 源码与测试静态盘点。
- 未执行：下载/解压二进制 ZIP、APP Kotlin 源码检查、APP 网络调用链核验、APP/Worker 代码修改、Android Gradle、真实 D1、Worker runtime、Cloudflare 日志、真机、Staging/生产 E2E。
- Worker 候选 HEAD 仍为 `548c250f826c6bf371304a006e1fc87a6ee341af`；最近 CI 仍为 Run #284 / `46263415153` SUCCESS（146/146 integration、syntax PASS）。本批只读，无新 CI。
- 未执行 DDL/DML、Secrets/bindings 修改、部署、PR merge。
- 本批仅新增文档；无业务代码回滚需求。

## 7. 下一步

1. DEV-A2 文件一旦出现在指定目录，核对字节大小、SHA-256、Git blob SHA 后解压审计；不要重复要求用户上传已存在的文件。
2. DEV-A2 本体可读后核对其真实网络调用：groups、ACK、links 是否实际调用，确认请求方法、token URL 拼接、重试和错误日志。
3. 冻结双端 POST Body 传输规范与旧 GET 兼容期；APP/Worker 在同一受控开发批次改造并加测试。
4. 先通过 Worker CI 与 Android Gradle，再分别安排 Room instrumentation、真机和受控环境联调。
5. 继续保持 Worker 候选分支独立，不 merge、不 deploy、不操作真实 D1。
