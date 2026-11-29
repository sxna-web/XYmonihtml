# 第671批｜DEV-A2 归档再定位与 Worker49 凭证传输安全评估

- 日期：2026-11-29
- 仓库：`sxna-web/XYmonihtml`
- APP 基线：6.00.50 DEV
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker 候选 HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- 性质：只读定位与安全设计评估；没有修改 APP/Worker 业务代码、API、DDL 或部署配置。

## 1. 本批恢复与资料复核

已重新读取：
- `AGENTS.md`、README、功能基线、开发进度、最新 AI 接手卡、工具可靠性总方案；
- 第670批会话记录与 DEV-A2/Worker49 V2/ACK 逐字段审计；
- DEV-A2 实施报告、DEV-A2 归档 README、A+B 统一 API 与生命周期协议 V2；
- Worker49 当前源码及对应 integration tests。

GitHub 当前分支列表为 8 个分支；Worker 候选 HEAD 仍为 `548c250f826c6bf371304a006e1fc87a6ee341af`。main 的 `app/versions/6.00.50/DEV-A2/` 目录当前只返回 README，未见 ZIP/PATCH。

为避免只重复旧搜索，本批又检查：
1. main DEV-A2 目录实际 contents；
2. 仓库 PR #2 的正文及 64 条评论，未找到 DEV-A2 ZIP/PATCH 或 user-attachments 下载链接；
3. 当前可搜索的 Library 文件，未找到匹配 DEV-A2 完整源码 ZIP 或 A1→A2 PATCH 的文件；返回的命中项与该源码无关；
4. GitHub commit search 对 DEV-A2 仍主要返回 README/实施记录/审计记录提交，不是二进制源码文件。

**结论边界：** 当前 GitHub 可读分支树、目标目录、PR #2 正文/评论和 Library 检索均未定位到 DEV-A2 二进制本体。此结果不证明用户从未上传，也不授权要求用户重复上传。保留 README 中已记录的最终预期身份：
- ZIP：2,432,258 bytes；SHA-256 `5c3decb10525091c634d3fc6a6c677c708e4c7e34f8e1e674ce97cbb78735d13`
- PATCH：136,676 bytes；SHA-256 `eb8f95a1919c1815347ae808d207153a5a37800635bd7466f51686801a185868`

在二进制可读之前，不能复核 Kotlin 真实实现、重新计算 ZIP SHA、执行完整 Gradle build 或宣称 APP A 端闭环完成。

## 2. Worker49 当前 token 传输的源码事实

在候选 HEAD 的 `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js` 中直接核对：
- `appGroupsForDeviceV2()`（约 L6064）从 `url.searchParams.getAll("token")` 读取 entitlement token 集；
- `appGroupsAckForDevice()`（约 L6483）同样从 URL query 读取 token 集；
- 当前 dispatcher 注册 `GET /api/app/groups` 与 `POST /api/app/groups/ack`（约 L7645-L7652）；
- 两条路径均没有从专用 header 或 ACK JSON body 读取 token 集的实现。
- token 数量限制为最多 100，单个 token 经 `s(..., 200)` 限长并去重。

因此，当前风险不是“卡密原文被放入 URL”，而是**可直接作为授权凭证使用的 entitlement bearer token 放在 URL query**。URL 可能被边缘访问日志、代理、诊断记录或错误追踪系统收集；HTTPS 不能消除 URL 被记录的风险。是否已有日志记录该参数，本批没有 Cloudflare 账户/日志证据，不能断言已经泄露。

现有 V2 协议文档也明确沿用重复 `token=` query 参数，因此需要双端协议演进，不能只改 Worker 或只改 APP。

## 3. 传输方案比较（本批不作最终冻结）

| 方案 | 优点 | 风险/代价 | 当前建议 |
|---|---|---|---|
| A. 多个自定义 Header | GET 语义不变；凭证不出现在 URL | 多 token header 合并/重复头规范、网关 header 总长度限制、CORS allow-headers、代理规范化均需验证；100 个 token 可能超过常见 header 限制 | 不作为首选 |
| B. 单个 Header 编码 token 数组 | 接口改动较小 | 编码不会缩短数据；100 个最长 token 仍可能触发 header size 限制；日志系统仍可能记录自定义头 | 仅适合严格限制 token 总长度的情况 |
| C. POST JSON body 携带 token 数组 | 支持多 token，容量管理清晰；不把 bearer token 放 URL；ACK 本来已有 JSON body，可一并携带 | GET snapshot 需增加 POST snapshot 入口或兼容方法；需定义 body 大小/字段校验、缓存与重试语义；APP/Worker 必须同步发布 | **优先建议进入双端设计评审** |

### 建议的兼容迁移轮廓（仅建议，未实施）

- 新客户端的 snapshot 请求改用 POST（可评估沿用 `/api/app/groups` 路径、增加 POST method），JSON body 至少包含 `schema_version=2`、`device_id`、`entitlement_tokens[]`。
- ACK 请求保留现有 `applied_generations[]` 与 `acks[]`，在同一 JSON body 增加 `device_id` 和 `entitlement_tokens[]`；FREE-only 设备允许空 token 数组，但仍必须由服务端既有 FREE grant 推导授权 scope。
- token 仍按服务端规则逐一验证、去重、最多 100 个；必须检查 body 总字节数和单项类型/长度，不可仅靠客户端限制。
- 现有 GET query 方式只作为迁移期兼容入口；在确认 APP 新版覆盖率与旧客户端策略前，不删除旧入口。新客户端不得继续把 token 放 URL。
- 请求日志、错误日志和诊断事件均不得记录 token 数组或完整 request body；即使做日志脱敏，也不能把它当作替代传输迁移的措施。
- 不把 device_id 当作认证凭证；不能信任请求体 admin/card 字段扩权。管理员 scope 继续由服务端验证的 entitlement 与 FREE grant 推导。

此建议不改变任何现有协议、路由或客户端行为；是否采用 POST body、路径及兼容期必须在双端源码可读后冻结。

## 4. Hash 字段的准确安全语义

Worker ACK handler 当前校验 `snapshot_hash` / `result_hash` 为 64 位 SHA-256 hex 格式并存储，但不从客户端实际 Room 内容重新计算这些 hash。因此：
- 目前只能称其为客户端提交的摘要字段/一致性元数据；
- 不能把格式校验等同于 Worker 已验证快照内容完整性；
- APP 本地仍需使用同一 canonicalization 规则，才能稳定识别相同 generation 的内容；
- 如要让服务端验证内容，协议必须提供可供服务端重算的规范化输入/摘要构造依据；仅提交一个 64 位字符串不能证明客户端数据正确。

DEV-A2 本体不可读，故 canonical JSON 规则、字段排序、Unicode、空值、数字格式、节点排序、hash 输入边界与 result hash 的计算时点仍未核实。后续必须提供 APP/Worker 双端固定向量，至少覆盖空目录、FREE-only、多管理员、同管理员多卡、Unicode 名称、空值/缺省字段、节点排序变化、同 generation 内容变化、tombstone 清理前后。

## 5. 下一步实施顺序

1. DEV-A2 ZIP/PATCH 本体可读后，先核验 SHA-256、ZIP integrity、patch apply 和 Kotlin 源码，不覆盖 DEV-A1/原始 6.00.50。
2. 审核 APP 的实际 API transport、Room transaction、LKG、默认空分组、ACK-after-commit 与 hash canonicalization。
3. 冻结双端 token transport 与兼容策略；在独立候选分支同时修改 APP/Worker，并加旧入口兼容与新入口拒绝 URL token 的测试。
4. 加入固定 hash 向量和请求体边界/多 token/FREE-only/过期 scope/跨管理员拒绝测试。
5. 再执行 Android 完整 Gradle build、Worker CI；其后分别安排 Room instrumentation、真机与受控环境端到端验证。

## 6. 本批执行边界

- 已执行：GitHub 文档读取、分支/目录/PR 评论/提交检索、Library 语义检索、Worker 源码与测试静态核对。
- 未执行：APP/Worker 业务代码修改、DDL/DML、真实 D1、Cloudflare 日志读取、Worker runtime、Android Gradle、Room instrumentation、APP 真机、Staging/生产 E2E、部署、PR merge。
- 当前 Worker 最新可核验 CI 仍为 Run #284 / `46263415153`，146/146 Worker integration、Worker syntax PASS；第671批无代码修改，因此没有新 CI。
- 不把上述静态审计称为真实运行环境验证。


## 归档定位补充复核

在本报告首次写入后又补查：PR #1 当前无评论；Library 检索范围扩大为 conversation + library，仍未找到 DEV-A2 ZIP/PATCH。命中结果为无关模拟后台 HTML。该补充不改变“当前可检索来源未定位到二进制”的结论，也不证明用户从未上传。
