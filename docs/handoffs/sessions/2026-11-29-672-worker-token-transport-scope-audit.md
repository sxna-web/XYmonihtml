# 第672批｜Worker49 APP Token 查询入口全量盘点与 POST Body 可行性复核

日期：2026-11-29  
仓库：`sxna-web/XYmonihtml`  
开始时 main HEAD：`e7dbc15fc937fe5632bee536fcd0c6b9fa5b6ed3`  
APP 基线：6.00.50 DEV  
Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`  
Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`  
Worker.js blob：`8b91ea34c185c80d855fb9670ed21b3e44ef8d2e`  
Worker integration test blob：`b87490c30fde9a30f12a987f99346937de4ad839`

## 1. 本批目标
在第671批凭证传输评估基础上，盘点 Worker49 所有 APP entitlement token URL query 入口，核对现有 body size/CORS 能力，并纠正 DEV-A2 归档状态。

## 2. 实际检查与结果

### APP 归档状态
- main 分支当前原始基线 ZIP 存在：`app/versions/6.00.50/StarJump-6.00.50-source.zip`，Git blob `176f88023962f27c759157f456cb85e0b295b563`。
- DEV-A1 ZIP/PATCH 已存在：ZIP 2,414,756 bytes / blob `12df40ec80be5ab7e9e8ff0f93550380fda25508`；PATCH 42,956 bytes / blob `da8af5212b0f55e1756fa25179eece5bc474f65c`。
- DEV-A2 目录目前只有 README（blob `ff986ab188b8a2ce9fc77e5bca6c90f2ffb48410`）；两个目标二进制路径均 404。
- DEV-A2 README 记录的最终大小/SHA 是待上传目标值，不是当前仓库存在性证明。
- GitHub Releases 当前为空；Issues 搜索无 DEV-A2 目标文件/SHA 命中。
- 不推断用户从未上传，不要求重复上传；以 main 真实目录为当前可读状态。

### Worker Token URL 全入口
对 Worker.js 全文搜索 `searchParams.getAll("token")`，确认共 4 处：
1. `appLinksForDevice` → GET `/api/app/links`
2. `appGroupsForDeviceV2` → GET `/api/app/groups?schema_version=2`
3. `appGroupsForDevice` → GET `/api/app/groups` 旧版兼容分支
4. `appGroupsAckForDevice` → POST `/api/app/groups/ack`（ACK 数组在 body，但 token/device_id 仍在 query）

因此第671批聚焦 groups V2/ACK 的风险范围不完整；双端迁移要覆盖 links，并明确旧 groups GET 的兼容/退役策略。

### POST Body 可行性
- `entToken()` 生成 HMAC-SHA256 后 Base64URL 无 padding，当前 token 长度固定 43 个 ASCII 字符。
- 每个接口 token 数量上限为 100。
- Worker `MAX_BODY=32*1024`；`readJson()` 检查 Content-Length、逐块统计实际字节、超限取消读取，并对 UTF-8 解码后字节数复核。
- CORS 已允许 POST 和 `Content-Type`，不需增加自定义 Header。
- 100 个当前 token 原始值约 4.3 KiB，加入 JSON 元数据仍明显低于 32 KiB；POST JSON body 可行，但仍需服务端严格校验 token 数量/格式/总字节。
- Worker 应用层未发现把完整 request URL/query token/完整 body 写入 console log 的代码；request ID 只从 `X-Request-Id` 或随机生成。没有 Cloudflare 账户日志证据，不能断言边缘日志是否记录 query，也不能声称发生泄露。

## 3. 本批产物
- 新增评估报告：`docs/audits/StarJump_Worker49_APP授权Token全入口盘点与POSTBody传输可行性评估_第672批_2026-11-29.md`
- 报告首次提交：`6ac7a85c5a7cc72e9653e0b8cec06fa74d31854a`
- 报告包含 APP 当前归档矩阵、四个 token query consumer、POST body 可行性、双端迁移候选矩阵、授权语义约束与必需回归测试。

## 4. 关键决策/未冻结项
- 优先建议 POST JSON body，不采用多 token 自定义 Header；因为当前 Worker 已允许 Content-Type 且 body 上限足够。
- 候选新接口：POST `/api/app/groups`、POST `/api/app/links`；ACK 保留 POST 但把 device_id/token 集迁入 body。
- 旧 GET query 入口保留迁移兼容窗口；新 POST 不得 fallback 到 query token。
- FREE-only 可提交空 token 数组，但授权 scope 必须来自服务端 FREE grant；device_id 不能单独授权。
- 多卡/多管理员需完整 token set；过期 token 仍只允许已有规则下的清理/ACK。
- 上述只是设计建议，未冻结协议；APP 源码本体不可读时不单边改 Worker。

## 5. 测试与环境边界
- 本批执行源码/配置静态检查与 GitHub 目录/Release/Issues 读取；未执行测试命令。
- 最近 Worker CI 仍为 Run #284 / `46263415153` SUCCESS：146/146 integration、Worker syntax PASS；本批无业务代码修改，无新 CI。
- 未执行 DEV-A1/原始 ZIP 解压、APP Kotlin 源码检查、Android Gradle、Room instrumentation、真实 D1、Worker runtime、Cloudflare 日志、APP 真机、Staging/生产 E2E。
- 未执行 DDL/DML、Secrets/bindings 修改、部署或 PR merge。

## 6. 回滚与下一步
- 本批仅新增审计文档，无业务代码回滚需求；如需撤销仅 revert 文档提交。
- 下一步第一优先：DEV-A2 ZIP/PATCH 一旦出现在 main，先核验文件大小、SHA-256、Git blob SHA，再解压审计真实 APP 网络调用。
- APP 本体可读后，核验 groups/ACK/links 实际调用与日志路径，冻结双端 POST Body 和旧 GET 兼容期，再同批实施 APP/Worker 改造与测试。
- 继续保持 Worker 候选分支独立，不 merge、不 deploy、不操作真实 D1。
