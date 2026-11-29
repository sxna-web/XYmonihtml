# 第673批｜Worker49 APP Links 授权范围与 POST Body 兼容语义复核

- 日期：2026-11-29
- 仓库：`sxna-web/XYmonihtml`
- APP 基线：6.00.50 DEV
- 开始时 main HEAD：`8a14d5777d95ef2cab45f44c4b784cacf097a138`
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- Worker.js blob：`8b91ea34c185c80d855fb9670ed21b3e44ef8d2e`
- Integration test blob：`b87490c30fde9a30f12a987f99346937de4ad839`

## 1. 目标

承接第672批，深入复核 Worker49 的 `GET /api/app/links` token scope 与测试语义，为后续双端 POST JSON Body 迁移补齐 Links 专属兼容要求；不在 APP DEV-A2 本体不可读时单边修改 Worker。

## 2. 开始前资料读取

已读取：
- `AGENTS.md`、`README.md`；
- `docs/星跃管理平台V2.5_功能基线与权限验收规范.md`；
- `docs/星跃管理平台V2.5_开发进度与测试验收记录.md`；
- `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`；
- 工具可靠性与总进度控制方案；
- 第672批会话记录与 POST Body 评估报告；
- A+B 联合设计、DEV-A2 实施记录、DEV-A2 README；
- APP DEV-A2 ↔ Worker49 V2/ACK 逐字段审计；
- Worker49 候选源码与对应 handler integration tests。

## 3. 实际操作与结果

### 3.1 GitHub 状态核验
- main 当前 HEAD：`8a14d5777d95ef2cab45f44c4b784cacf097a138`。
- Worker 候选 HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`，与第672批相同。
- main 的 DEV-A2 目录仅有 README；ZIP/PATCH 两目标文件不存在于当前目录树。
- APP 动态分组分支 tree 中未找到 DEV-A2 ZIP/PATCH 或可读 Kotlin DEV-A2 源码。
- 不推断用户从未上传，不要求重复上传。

### 3.2 Links handler 与测试
- 静态读取 Worker.js `appLinksForDevice()`、Groups V2、ACK、`readJson()`、CORS/dispatcher。
- Links 当前只查询该设备有效且未过期 entitlement，并复核当前 card owner/status/manual_disabled/card expiry。
- Links 对 token 的规则是“至少一个 token 匹配即可返回对应管理员链接”，而不是 Groups V2 的“设备全部 entitlement token 必须完整”。
- integration tests 明确证明：两个管理员 token 返回两个管理员 links；只提供 admin-a token 仅返回 admin-a links，不得读取 admin-b links。
- Links 当前不查询 FREE grants；空 token 返回 403 `BAD_TOKEN`。这只是当前代码事实，FREE-only 是否应看到购买链接仍是产品待确认项。
- 过期 entitlement token 不授权 Links；ACK 过期 scope 语义不得被错误复用到 Links。

### 3.3 Body parser
- `readJson()` 当前有 32 KiB 流式字节限制、UTF-8 fatal decode、JSON object 校验。
- 当前通用 parser 对 Content-Type 缺失允许继续解析；若新增专用 POST body route，是否强制 `application/json` 必须显式决定并测试。
- CORS 已允许 POST 与 Content-Type。

## 4. 本批产物

- 新增审计报告：
  `docs/audits/StarJump_Worker49_APPLinksTokenScope与POSTBody兼容语义复核_第673批_2026-11-29.md`
- 创建 commit：`16ebad42583fdcfe34bdc9c85b6ca79b042f5b9a`
- 报告内容覆盖 Links 当前授权语义、与 Groups V2 的差异、POST body 迁移约束、FREE-only 待确认项及测试边界。

## 5. 决策与禁止事项

- 不把 Links 的 partial-token 语义改成 Groups V2 完整 token-set 校验；是否改变必须有明确产品/API决定。
- 不推断 FREE grant 自动授权 Links。
- 新 POST 不得从 URL query fallback 读取 token；旧 GET query 仅作兼容窗口，退役条件待 APP 版本调用链核实。
- DEV-A2 ZIP/PATCH 本体未核实前，不实施 Worker 单边 transport migration。
- 不恢复五固定槽位、旧静态订阅 URL、旧 nodes/free feed。

## 6. 测试与环境边界

- 本批仅执行 GitHub tree/文件读取与静态源码/测试审计；没有运行新的测试命令或 GitHub Actions。
- 最近可核验 Worker CI 仍为 Run `46263415153`（#284），146/146 integration 与 Worker syntax PASS；这是历史候选 runner 证据，不是本批新测试。
- 未执行 Android Gradle、Room instrumentation、真机、真实 D1、Worker runtime、Cloudflare 日志、Staging/生产 E2E。
- 未执行 DDL/DML、未修改 Secrets/bindings、未部署、未合并 PR。

## 7. 回滚与下一步

- 本批仅新增文档，无业务代码回滚需求；如需撤销仅 revert 文档 commit。
- 下一步唯一优先：DEV-A2 ZIP/PATCH 一旦有新路径/附件线索，先核验 size、SHA-256、Git blob，再解压审查 APP Groups/ACK/Links 实际调用、Room transaction、LKG、hash canonicalization 与日志脱敏。
- APP/Worker 双端源码与行为核对完成后，再冻结 POST Body 与旧 GET 兼容窗口；Groups 与 Links 分别定义 token completeness、过期 scope、FREE grant 语义。
- Worker 候选分支保持独立；不 merge、不 deploy、不操作真实 D1。
