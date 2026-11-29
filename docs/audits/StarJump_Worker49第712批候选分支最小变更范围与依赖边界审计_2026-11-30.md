# 星跃 Worker49 第712批｜候选分支最小变更范围与依赖边界审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-712
- main：`7b8319c16398e889bda3f5e243ef7545a87284b5`
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`（此前核验HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`）
- 状态：`CANDIDATE_SCOPE_MAPPED / BRANCH_DIVERGED / NO_CHERRY_PICK / MINIFLARE_BLOCKED`

## 1. 本批工作

重新读取根目录AGENTS、README、最新AI接手卡、功能基线、开发进度、工具可靠性总方案、第711批报告/会话及Batch77准入契约；复核main与候选分支差异，并识别Worker49相关文件的直接依赖。

## 2. 分支漂移复核

GitHub compare结果：
- 状态：diverged
- 候选分支领先main：894 commits
- 候选分支落后main：588 commits
- merge base：`665c978e4e8d847d6700217175187e3c5a5c7c52`
- 与第711批相比，落后数由580增加至588。
- 禁止整体合并候选分支，禁止用候选Worker.js覆盖main。

## 3. Worker49直接文件范围

候选分支中识别到以下直接相关文件：
1. `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`（blob `5d766c2d9c4901aa894839a6645096f1bd6de9b8`）
2. `worker-auth-adapter.mjs`（blob `58a1a8e6fc85f96b8aa35847946127d08b5c2320`）
3. `worker-auth-adapter.test.mjs`
4. `worker-handler.integration.test.mjs`（blob `9d2a341b0723aed7e581e0a5e72eab39663a907f`）
5. `worker-handler.sqlite-compat.integration.test.mjs`（blob `66acf7af55bc80ce7e55f3a3a0fbbab096b9e8e4`）
6. `.github/workflows/worker-auth49-tests.yml`（blob `6343a0ad0d0d9d1d8fb29e4106de3497b309fd5e`）
7. `tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`（blob `6fd62f714d28aa867a55d98aa3f44a57b13db23e`）

## 4. 关键依赖与最小摘取风险

候选Worker.js开头直接导入Protocol66模块：
- `card-group-admin-handler.mjs`
- `card-group-admin-service.mjs`
- `card-group-admin-d1-adapter.mjs`
- `card-owner-transfer-d1-adapter.mjs`

这些模块又依赖同目录SQL plan及跨目录授权模块。故不能仅摘取Worker.js与Auth49目录；至少需要逐层追踪完整ES module import图、关联SQL候选DDL、路由/协议契约和现有main接口基线。

候选分支相对共同基点还包含大量Protocol66、APP身份迁移、RC1页面、数据库候选迁移、审计/发布报告等非单一Auth49变更。它们不能因为与Worker.js处于同一分支就自动纳入最小移植范围。

本批只确认直接导入边界与候选文件清单，尚未完成所有间接依赖、路由冲突、main兼容性和测试覆盖的逐项审查。因此当前不能生成安全的cherry-pick提交序列。

## 5. 测试证据校准

第711批确认的候选Actions 177/177仍只覆盖候选分支Node mock/Worker handler/SQLite兼容测试。SQLite Promise.all由单同步连接串行化，不是D1并发；SQLite不是Miniflare，也不是Cloudflare D1。main没有因此获得177项通过结论。

## 6. Miniflare与D1准入

- Cloudflare截图记录：production Runtime页面显示compatibility_date=2026-11-22；flags区域截图为空；active版本短ID与日期来自不同页面，未完成逐版本API级关联。
- production页面的DB绑定显示名starjump-staging；Batch77明确production一律拒绝，名称含staging不是隔离证明。
- 当前执行环境此前实测无Docker/Podman/bwrap等OS级禁网工具，unshare -n失败；Miniflare/workerd仍不得启动。
- Batch77要求远端D1 default-deny、精确数据库ID/Worker/binding身份独立核验、独立读/写/清理授权；CI保持离线。

## 7. 本批未执行事项

未cherry-pick、未merge、未修改Worker/APP/DDL/API/测试/workflow；未安装或启动Miniflare/workerd；未连接Cloudflare或真实D1、未执行SQL；未读取/修改Secrets或bindings；未部署。

## 8. 下一步

1. 在共同基点与main之间逐文件核对Worker49所需功能是否已由main后续提交吸收。
2. 建立候选Worker49的完整静态import图，列出直接/间接模块、Protocol66契约、DDL依赖。
3. 将功能性改动与候选分支中无关的APP身份/RC1/其他批次变更分开。
4. 只有确认main缺口、依赖闭包和兼容性后，才提出逐文件移植方案；未经用户授权不提交cherry-pick。
5. OS级禁网环境满足前，Miniflare继续保持未运行；真实D1、部署和整体merge继续禁止。
