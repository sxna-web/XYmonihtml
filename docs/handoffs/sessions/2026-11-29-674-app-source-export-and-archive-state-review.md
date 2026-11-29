# 第674批｜APP 源码导出路径、分支内容与 CI 现状复核

- 日期：2026-11-29
- main 开始 HEAD：`e0ea5fce945148d95aa65798c2970ed8a43c9099`
- APP 分支 HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`
- Worker 分支 HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`

## 1. 目标
继续定位 DEV-A2 本体是否有新的可读路径/导出 artifact，核对 APP 分支现有 source-export/source-audit workflow 是否可帮助获取 DEV-A2，并刷新 Worker CI/PR 状态。

## 2. 资料读取
本批重新读取 AGENTS、功能基线、开发进度、最新 AI 接手卡、工具可靠性总方案、第673批会话与审计报告，以及 APP A+B 实施记录、Worker V2 协议记录和 workflow 文件。

## 3. 实际执行与结果

### 3.1 GitHub tree
- main HEAD 为 `e0ea5fce945148d95aa65798c2970ed8a43c9099`。
- APP branch HEAD 为 `bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`。
- Worker branch HEAD 为 `548c250f826c6bf371304a006e1fc87a6ee341af`。
- main DEV-A2 目录当前只有 README；ZIP/PATCH 目标文件不存在于该目录 tree。
- APP branch tree 包含原始 6.00.50 ZIP 与 workflow，但未发现 DEV-A2 ZIP/PATCH 或 Kotlin/Java 动态同步源码副本。

### 3.2 Source Export/Audit workflow
- 读取 `.github/workflows/starjump-app-650-source-export.yml` 全文，确认其只导出锁定的原始 `StarJump-6.00.50-source.zip`，校验固定 SHA-256 后上传原始 ZIP、SHA256SUMS、EXPORT-METADATA。
- 读取 `.github/workflows/starjump-app-650-source-audit.yml` 全文，确认只扫描同一原始 6.00.50 ZIP，生成静态 source-audit.md。
- 两个 workflow 均不能导出/审计 DEV-A2，不能用来证明 DEV-A2 已存在或已实现。
- APP branch 的 workflow runs 查询未发现可引用的 source-export/source-audit run。当前 GitHub 工具未提供 workflow_dispatch 写动作，本轮未触发 workflow、未伪造 artifact 证据。

### 3.3 Worker CI / PR
- Worker branch 最新 runs 查询结果为 #284 / `46263415153` success，head 与当前候选 HEAD 一致；#283 failure 被 #284 覆盖。
- 本轮未发现比 #284 更新的 Worker run。
- PR #2 open/draft/未合并；PR #3 closed/未合并。无 PR merge 操作。

## 4. 产物
- 审计报告：`docs/audits/StarJump_APP源码导出工作流与DEV-A2可读性及WorkerCI状态复核_第674批_2026-11-29.md`。
- 报告 commit：`a471d1dde0bb8d07f448d3b2f10c173041c99dbc`。

## 5. 结论
- 没有新的 DEV-A2 本体路径或可读源码线索。
- 已存在的 APP source-export/source-audit 只针对原始基线，不能替代 DEV-A2。
- Worker 候选没有新提交或新 CI，#284 仍是最新可核验候选测试。
- 不要求用户重复上传，不推断用户从未上传；仅记录当前可访问仓库 tree。
- 未实施 APP/Worker 业务代码修改，不单边推进 POST Body migration。

## 6. 测试与边界
- 本批执行 GitHub refs/tree、workflow 文件、workflow runs、PR 状态只读检查。
- 未下载/解压 ZIP，未复算 SHA-256；未运行 source-export/source-audit、Android Gradle、Room instrumentation、APP 真机或新 Worker CI。
- 未执行真实 D1、Worker runtime、Cloudflare 日志、Staging/生产 E2E；未执行 DDL/DML、Secrets/bindings 修改、部署或 PR merge。

## 7. 回滚与下一步
- 本批仅新增文档；回滚可 revert 审计报告与本会话记录 commits。
- 下一批优先：有新 DEV-A2 附件/路径线索时，先核验 size/blob/SHA-256，再审计 APP Groups/ACK/Links、Room transaction/LKG、hash vectors 与 ACK-after-commit。
- 原始基线 workflow 只适合重新查看原始 6.00.50，不解除 DEV-A2 阻塞。
- Worker 候选保持独立；未完成 APP 本体核对前不实施单边 token POST Body migration。
