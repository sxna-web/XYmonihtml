# 第674批｜APP 源码导出路径、分支内容与 CI 现状复核

- 日期：2026-11-29
- main 开始 HEAD：`e0ea5fce945148d95aa65798c2970ed8a43c9099`
- APP 分支：`feature/starjump-app-650-dynamic-groups-ab`，HEAD `bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`
- Worker 分支：`feature/starjump-worker-dynamic-groups-ab`，HEAD `548c250f826c6bf371304a006e1fc87a6ee341af`
- 性质：GitHub 仓库/Actions 元数据与 workflow 静态核验；未运行新 workflow、未读取 ZIP 二进制内容、未修改业务代码。

## 1. 本批目标

承接第673批，继续检查 DEV-A2 本体不可读时是否存在新的 APP 源码恢复路径、已运行的只读导出/审计 workflow、分支内容变化或新的 Worker CI 证据。目标是避免误把原始基线导出当作 DEV-A2，也避免因二进制文本接口限制误判文件状态。

## 2. 当前分支和文件状态

### main
- 开始 HEAD：`e0ea5fce945148d95aa65798c2970ed8a43c9099`。
- 原始基线 ZIP 路径 `app/versions/6.00.50/StarJump-6.00.50-source.zip` 存在，Git blob `176f88023962f27c759157f456cb85e0b295b563`。
- DEV-A1 ZIP/PATCH 已归档，沿用第672/673批核验的文件身份。
- `app/versions/6.00.50/DEV-A2/` 仅返回 README；ZIP/PATCH 两个目标路径当前仍未出现。
- 不把 DEV-A2 README 记录的大小/SHA 当成当前 GitHub 二进制的证据。

### APP 动态分组分支
- HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`。
- recursive tree 中有原始 6.00.50 ZIP，以及 source-export/source-audit/build 等 workflow。
- 未发现 DEV-A2 ZIP/PATCH 或可读 Kotlin/Java 动态同步源码副本；最近提交列表主要为源码导出 workflow 与文档/接手记录，不能视为 DEV-A2 实现已进入该分支。

## 3. 新发现：只读源码导出 workflow 的真实范围

分支中存在：
- `.github/workflows/starjump-app-650-source-export.yml`
- `.github/workflows/starjump-app-650-source-audit.yml`

Source Export workflow：
- 触发方式为 `workflow_dispatch` 或该 workflow 文件对 main 的 push。
- 固定读取 `app/versions/6.00.50/StarJump-6.00.50-source.zip`。
- 校验锁定 SHA-256：`1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`。
- 校验 ZIP 后只上传原始基线 ZIP、SHA256SUMS 与 EXPORT-METADATA；不修改源码。
- 因其输入路径固定为原始 6.00.50 ZIP，它不能导出 DEV-A1/DEV-A2，也不能代替 DEV-A2 归档。

Source Audit workflow：
- 只读扫描同一个锁定的原始 6.00.50 ZIP，生成 source-audit.md artifact。
- 会打印指定 Kotlin 文件片段、APP API call sites 和 proxy-group UI/persistence 入口。
- 它不是 DEV-A2 源码审计；不能拿其结果证明 DEV-A2 网络调用、Room 事务或 hash canonicalization。
- 该 workflow 文件在 APP 分支 tree 中存在，但本轮没有找到该 APP 分支对应的 workflow run 证据；不能称其已运行或 artifact 已生成。

本轮已读取 workflow 全文与基线 README，确认其输入固定指向原始 ZIP。当前连接的 GitHub 工具没有 workflow_dispatch 写操作能力，本轮没有尝试伪造 dispatch，也没有修改 workflow 触发条件。

## 4. Worker CI、PR 状态复核

通过 GitHub Actions runs API 按 Worker 分支查询：
- 最新 run #284 / ID `46263415153`，completed/success，head `548c250f826c6bf371304a006e1fc87a6ee341af`。
- #283 / ID `46263381625` 为 failure，随后由 #284 修复覆盖。
- 本次查询返回的该分支最新 20 个 runs 中，没有比 #284 更新的 run。
- #284 历史结果：Worker integration 146/146、Worker syntax PASS；其他隔离测试组 293 项总数来自第668批归档。它们是 GitHub runner SQLite/mock-D1/Node 测试，不是真实 D1/Worker runtime。

PR 列表：
- PR #2：open、draft、未合并，base main。
- PR #3：closed、未合并，base 为 Worker 候选分支。
- 不执行 PR merge；Worker 候选分支保持独立。

## 5. 本批结论

1. 当前没有新的 DEV-A2 二进制路径或可读 Kotlin 源码线索。
2. APP 分支已有的 source-export/source-audit 仅针对原始 6.00.50 基线，不能作为 DEV-A2 的替代品。
3. 本轮没有 APP 分支 source-export/source-audit run 证据；不声称已有 artifact。
4. Worker 候选分支仍停留在第668批验证 HEAD，最新可核验 CI 为 #284；本轮无新 CI。
5. 不要求用户重复上传，不推断用户从未上传；只陈述当前可访问 GitHub tree 的状态。

## 6. 执行边界

本批已执行：
- 重新读取 AGENTS、功能基线、最新接手卡、开发进度、可靠性总方案和第673批记录；
- 核对 main、APP branch、Worker branch refs 与 recursive tree；
- 检查 APP source-export/source-audit workflow 全文；
- 查询 Worker branch 最近 workflow runs、仓库 PR 状态与 APP branch 最近提交。

本批未执行：
- 未下载或解压原始/DEV-A1/DEV-A2 ZIP；未复算 ZIP SHA-256；
- 未运行 Android Gradle、Kotlin 编译、Room instrumentation 或真机；
- 未运行 source-export/source-audit workflow；
- 未运行新的 Worker CI；
- 未执行真实 D1、Worker runtime、Cloudflare 日志、Staging/生产 E2E；
- 未执行 DDL/DML、未修改 Secrets/bindings、未部署、未合并 PR。

## 7. 下一步

- 继续以 DEV-A2 本体为 APP 双端协议审计前置条件；若出现新附件、路径或提交线索，先核验大小、Git blob 和 SHA-256，再解压审查。
- 不要用原始基线 source-audit 替代 DEV-A2 检查；DEV-A2 可读后优先检查 Groups/ACK/Links 网络调用、token URL 构造与日志、Room 原子提交/LKG、hash canonicalization 固定向量、ACK-after-commit。
- 若只需要重新查看原始基线，可由仓库已有 workflow 只读导出；但这不会解除 DEV-A2 阻塞。
- Worker 不做单边 POST Body 改造；待 APP 本体可读后再冻结双端契约。
