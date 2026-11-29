# 第673批｜Worker49 APP Links 授权范围与 POST Body 兼容语义复核

- 日期：2026-11-29
- APP 基线：6.00.50 DEV；DEV-A2 ZIP/PATCH 当前仍未出现在 main 归档目录。
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- Worker.js blob：`8b91ea34c185c80d855fb9670ed21b3e44ef8d2e`
- Worker integration test blob：`b87490c30fde9a30f12a987f99346937de4ad839`
- 性质：只读静态源码与测试审计；未修改 APP/Worker/DDL/API，不代表真实 D1 或 Worker runtime 验证。

## 1. 本批目标与当前仓库状态

承接第672批，进一步检查所有 token query consumer 中尚未细化的 `GET /api/app/links`，避免后续只把 groups/ACK 改成 POST body，却在 links 上误改授权范围或继续忽略其兼容语义。

本轮重新读取 AGENTS、README、功能基线、开发进度、最新接手卡、工具可靠性总方案、第672批会话/报告、A+B 联合设计、DEV-A2 实施记录及 Worker V2/ACK 协议审计。

GitHub 当前核验：
- main HEAD：`8a14d5777d95ef2cab45f44c4b784cacf097a138`。
- Worker 候选 HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`，与第672批一致。
- main 的 `app/versions/6.00.50/DEV-A2/` 目录只有 README；ZIP/PATCH 目标文件未出现。
- APP 动态分组分支 `feature/starjump-app-650-dynamic-groups-ab` 当前 tree 中仍没有 DEV-A2 ZIP/PATCH，也没有可读的 Kotlin DEV-A2 源码副本。
- 不推断用户从未上传，不要求重复上传；以当前可核验仓库树为界。

## 2. APP Links 当前真实授权语义

Worker49 的 `appLinksForDevice()`（Worker.js 约第5618行）当前行为：

1. 从 URL query 读取 `device_id` 和重复 `token` 参数；去空、去重，最多100个去重 token。
2. 没有 token 时返回 403 `BAD_TOKEN`。
3. 只查询该设备当前有效、未过期 entitlement，并同时复核卡密 owner、used 状态、manual_disabled 与卡密自身 expires_at。
4. 对每个 entitlement 检查请求 token 集；只把匹配的 entitlement 加入授权集合。
5. 至少有一个 entitlement 匹配即可返回成功；按匹配到的管理员范围读取启用的 `app_links`。
6. 不匹配的其他 entitlement 不会被授权，也不会泄露其管理员链接。
7. 当前实现不查询 `app_free_grants`，因此 FREE-only 设备没有 entitlement token 时不能通过此接口读取购买/入口链接。

对应 integration tests（测试文件约第1087–1115行）明确覆盖：
- 提供两个管理员的两个有效 token 时，返回两个管理员的链接；
- 只提供 admin-a 的 token 时，只返回 admin-a 的链接，不能读取 admin-b 的链接。

## 3. 与 Groups V2 的关键差异

| 项目 | Groups V2 | Links 当前实现 |
|---|---|---|
| 请求 | GET /api/app/groups?schema_version=2 | GET /api/app/links |
| token 完整性 | 必须覆盖设备所有 entitlement rows；缺少任一则 403 INCOMPLETE_ENTITLEMENT_SET | 至少一个 token 匹配即可；返回匹配 token 对应管理员链接 |
| 过期 entitlement | 保留设备绑定 scope，供既有到期清理/ACK流程使用；不恢复 CARD 读取 | 只查当前有效 entitlement；过期 token 不授权 links |
| FREE grant | 独立按 device/admin grant 并入 catalog | 当前不查询 FREE grant |
| 多管理员 | 一个完整快照，不能静默缺管理员 | 可返回部分授权管理员的 links，不泄露其他管理员 |

这不是本批直接判定的安全漏洞：Links 当前按“单个 entitlement 只授权其管理员链接”实现，单 token 返回单管理员链接是明确回归测试保护的隔离行为。但它与 Groups V2 的“完整设备目录快照”语义不同，不能在 POST 迁移时不加区分地复用 Groups V2 的完整 token-set 校验。

## 4. POST Body 迁移的实施约束（尚未冻结）

第672批已经确认 POST JSON body 在现有 32 KiB `readJson()` 限制下容量足够。本批进一步确定，未来如新增 `POST /api/app/links`：

- Body 至少应承载 `device_id` 与 `entitlement_tokens[]`；不信任客户端提交的 admin/card IDs。
- 应明确保留当前 Links 授权语义：逐个 entitlement 匹配、仅返回实际匹配管理员的 links；不要擅自强制“所有 entitlement token 必须齐全”，除非产品/API 规则另行确认。
- 同样不能因为 Groups V2 支持 FREE-only 就推断 Links 应向 FREE grant 开放；当前 Links 不含 FREE grant 逻辑。是否需要 FREE-only 用户看到购买入口，属于产品规则待确认，不能在技术迁移中暗自改变。
- 过期 entitlement 不得仅因 ACK 仍保留 token 就恢复 links 读取；Links 当前只认有效 entitlement。
- 新 POST 不得从 URL query fallback 读取 token；若 query 中出现 token，应拒绝或明确忽略，并由固定测试保证 bearer token 不被新客户端拼入 URL。
- 旧 GET query 继续作为兼容入口，迁移窗口与退役条件需在 APP 源码可读、客户端版本覆盖情况明确后确定。
- 错误、日志、诊断与审计不得写入 token 数组或完整 body；只记录 request ID、结果码、token 数量和耗时等非凭证元数据。
- `readJson()` 已提供 32 KiB 流式字节上限、UTF-8 fatal decode、JSON object 校验；但当前通用 parser 对缺失 Content-Type 仍允许继续解析。新专用 POST route 是否强制 `Content-Type: application/json` 应显式决定并测试，不要误以为 readJson 已强制要求该 Header。

## 5. 本批新增结论

1. 第672批“4个 token query consumers”清单仍成立。
2. Links 与 Groups V2 的 token completeness、过期 scope、FREE grant 语义并不相同；未来 POST body 迁移必须分别定义，不能共用一个未经区分的校验函数。
3. Links 当前 partial-token 行为已有集成测试保护，任何改动都应新增正反例并保留跨管理员隔离。
4. FREE-only Links 可见性是待产品决定项；当前源码事实是拒绝空 token，不代表已确认产品必须开放或禁止。
5. APP DEV-A2 本体不可读，故不能确认 APP 是否调用 Links、如何传 token、是否在错误日志中暴露 URL。不能单边实施 Worker transport migration。

## 6. 测试证据与执行边界

本批实际执行：
- GitHub main、Worker 候选分支、APP 动态分组分支 tree 核验；
- Worker49 `appLinksForDevice`、Groups V2、ACK、`readJson()`、CORS/dispatcher 相关源码静态读取；
- Worker integration tests 中 Links 多管理员与单 token 隔离用例静态读取。

本批未执行：
- 未运行新的测试命令或 GitHub Actions；最近可核验候选 CI 仍为 Run `46263415153`（#284），146/146 Worker integration 与 Worker syntax PASS；
- 未下载/解压 DEV-A2 二进制、未核验 ZIP SHA-256；
- 未执行 Android Gradle、Room instrumentation、APP 真机；
- 未执行真实 D1、Worker runtime、Cloudflare 日志、Staging/生产 E2E；
- 未执行 DDL/DML、未修改 Secrets/bindings、未部署、未合并 PR。

## 7. 下一步

唯一优先任务仍是取得 DEV-A2 ZIP/PATCH 的可读本体线索并核验文件身份。可读后先检查 APP 是否真实调用 Links、Groups、ACK，确认 URL 构造、重试、错误日志及 token 生命周期；然后由 APP/Worker 双端共同冻结 POST body 传输契约，分别保留 Groups V2 的完整 token set 规则与 Links 当前逐 entitlement 授权规则，并明确 FREE-only Links 产品决定。未完成双端核对前不改 Worker 路由。
