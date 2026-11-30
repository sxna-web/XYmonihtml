# 星跃管理平台项目资料库

本仓库用于保存星跃管理平台 V2.5 的项目规范、需求基线、权限规则、实施记录和验收资料。

## AI / 开发人员必读

**每次新会话先读：** [最新 AI 接手卡](docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-30.md)。再按根目录 `AGENTS.md` 的完整顺序读取总进度、工具可靠性方案及模块资料。

**开始任何星跃管理平台相关任务前，必须先阅读根目录 `AGENTS.md`，再阅读任务对应的项目文档。**

核心基线：
- [星跃管理平台 V2.5 功能基线与权限验收规范](docs/星跃管理平台V2.5_功能基线与权限验收规范.md)

## 文件归类与版本管理

后续上传、新增和更新的文件统一按模块归档，版本更新放回对应模块目录；原始版本保留，不随意覆盖。具体执行规则见 docs/星跃项目仓库目录归类与版本更新规范.md。

## 项目保护说明

现有正式 Cloudflare D1 数据库和 Worker 必须优先保护。未经用户明确批准，不得破坏性修改数据库、线上数据、密钥或部署环境。文档中的规划不代表已经实现；所有实现状态必须以当前源码和测试证据为准。

## 建议文档目录

- `AGENTS.md`：所有 AI 和开发人员的强制协作规则
- `docs/`：业务需求、权限矩阵、数据生命周期、API 约定、测试验收和版本记录
- `CHANGELOG.md`：项目文档与实现变更记录

敏感凭证、真实订阅 URL、卡密、令牌和数据库密钥不得提交到仓库。

## StarJump APP 当前开发基线

**后续 APP 研发只使用 6.00.50 DEV。** 6.00.47 / 6.00.48 只读保留，不得自动选用或覆盖。

- [6.00.50 版本基线与交付报告](docs/app/versions/6.00.50/APP_版本基线锁定与DEV交付报告_2026-11-29.md)
- [6.00.50 源码包目录说明](app/versions/6.00.50/README.md)
- [6.00.50 ARM64 构建工作流](.github/workflows/starjump-app-650-build.yml)
- [本次独立会话记录](docs/handoffs/sessions/2026-11-29-app-650-version-lock-and-dev.md)

注意：6.00.50 ZIP 已生成并交付，但尚待用户上传到 `app/versions/6.00.50/StarJump-6.00.50-source.zip`。在该文件进入仓库前，任何新会话必须先索取/上传，不得从 47/48 继续修改。


## 2026-11-29｜6.00.50 源码上传与构建状态更正

6.00.50 ZIP 已由用户上传到 `app/versions/6.00.50/StarJump-6.00.50-source.zip`。Git blob SHA `176f88023962f27c759157f456cb85e0b295b563`；ZIP 大小 2,355,724 bytes；交付包 SHA-256 `1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`，已核验一致。

当前 Actions 运行 `46184869195`：https://github.com/sxna-web/XYmonihtml/actions/runs/46184869195 。源码校验、工具链准备和 LibCore AAR 构建/校验通过；ARM64 APK 编译仍在进行，尚无 APK Artifact。早期“尚待用户上传 ZIP”的说明是历史状态，以本段为准。


## 2026-11-29｜6.00.50 CI 构建结果与签名阻塞

GitHub Actions run 46184869195 已完成且结论 success，Artifact ID 15279088043。APK 元数据为 `com.xingyue.app`、6.00.50、versionCode 360、应用名“星跃”、ARM64。下载后 APK 17,023,200 bytes，SHA-256 `ff0e1609cc3fd4cbc8f5cccb55dcdcfe7ee975225cde38f3ba681837e7ef747b`，Artifact 附带 checksum 验证通过，ZIP 完整性通过。

**重要：APK 未签名，不可作为可安装包交付。** APK 内无 v1 签名文件及 v2/v3 APK Signing Block；构建日志中 LOCAL_PROPERTIES 为空。需要用户先确认已有 keystore 或明确同意生成新发布密钥，再配置 GitHub Actions Secrets、Gradle 签名和 apksigner 验签门禁。没有完成签名与真机测试前，不称为可安装/可发布版。

详细审计记录：docs/handoffs/sessions/2026-11-29-650-ci-build-apk-unsigned-audit.md。


## 2026-11-29｜APP 动态分组 A+B DEV-A1 / DEV-A2 归档状态

- DEV-A1 两个文件已由用户上传到 `app/versions/6.00.50/DEV-A1/`，大小与本地归档及 GitHub blob SHA 核验一致。
- DEV-A2 上传目录已建立：`app/versions/6.00.50/DEV-A2/`；完整源码 ZIP 与 DEV-A1→DEV-A2 补丁已生成，等待用户上传。
- DEV-A2 实施报告：[APP 动态同步主链路实施记录](docs/app/versions/6.00.50/APP_动态分组A+B_DEV-A2_APP动态同步主链路实施记录_2026-11-29.md)。
- 最新会话记录：[第664批 DEV-A2](docs/handoffs/sessions/2026-11-29-664-app-dev-a2-dynamic-sync.md)。
- Worker 候选分支 `feature/starjump-worker-dynamic-groups-ab` 的 Actions #270 有 140 项集成测试通过；未合并 main、未部署、未写真实 D1。
- DEV-A2 尚未完成完整 Android Gradle 构建、真机迁移/安装测试，不是发布 APK。下一步先核验用户上传的 DEV-A2 文件，再运行 Android 构建。


## 2026-11-30｜DEV-A2 第761批候选重建与 APP body transport

- APP 候选分支：`feature/starjump-app-dev-a2-rebuild`；当前代码基线 commit `82c2dc9dd5bc60033fabf6e208a2cb0a76643f57`。
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`；body credential transport v1、H2/H3 immutable receipt guards 的隔离 CI 已通过。
- APP Room v11：增加 ACK canonical bytes BLOB 与 H2/H3 持久化 DAO 基础；APP API 层已提供 groups snapshot POST、ACK POST、links POST body transport v1。
- DEV-A2 Run `46422188244` SUCCESS：Kotlin unit tests、Release Kotlin compile、Room v11 Schema、patch apply/round-trip、ZIP integrity 与 SHA256 全部通过。
- 最新 Artifact：`StarJump-6.00.50-DEV-A2-Rebuilt-Candidate`，ID `15378628805`。源码 ZIP SHA-256 `96c0e75ef5038cec033fced20eb19d3638519f4a803968f33a1ef3bf59bb41a1`；patch SHA-256 `1b8011324ea4200c075fd7bcf229eb5c5523803aba2a4a8082c575eae773ece6`。
- **此工件是源码 ZIP + patch + checksums，不是 APK。** 仍未完成 APP 快照应用事务/LKG、H2 真实提交后发送、H3 24h 清理与 WorkManager ACK 重放、真机/Room instrumentation/真实 APP↔Worker 联测。
- 不要求用户下载或重新上传当前候选文件；不 merge/cherry-pick main、不部署、不执行真实 D1 操作。
