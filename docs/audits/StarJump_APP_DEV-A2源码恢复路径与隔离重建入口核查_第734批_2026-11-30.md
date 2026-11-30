# 第734批｜APP DEV-A2 源码恢复路径与隔离重建入口核查

- 日期：2026-11-30
- 仓库：`sxna-web/XYmonihtml`
- APP 基线：6.00.50 DEV
- 性质：历史工件恢复、GitHub 归档核验与隔离恢复入口准备；未修改 APP 业务源码，未构建 DEV-A2。

## 1. 本批目标

用户当前没有 DEV-A2 ZIP/PATCH 文件。本批不再要求用户上传不存在的文件，改从仓库已有原始 6.00.50、DEV-A1 补丁和历史 Actions 工件寻找恢复路径。不得把原始基线工件或实施报告冒充 DEV-A2。

## 2. 找回的真实工件

从 GitHub Actions run `46250684161`（StarJump APP 6.00.50 Source Inspect）下载 Artifact：
- Artifact ID：`15305393954`
- 名称：`StarJump-6.00.50-Source-Extracted-ReadOnly.zip`
- 大小：2,317,256 bytes
- SHA-256：`40f91b3731832441859f333fda075dac769318c0dba2a2ec7b3adc9be2121347`
- ZIP 完整性：`unzip -t` PASS
- 解压后包含 622 个条目，是锁定的原始 6.00.50 DEV 源码提取工件；不是 DEV-A1 或 DEV-A2。

下载文件位于本轮工作容器：`/mnt/data/StarJump-6.00.50-Source-Extracted-ReadOnly.zip`。本轮已解压到临时工作目录 `/mnt/data/starjump-rebuild/base`，不修改仓库原始 ZIP。

原始源码 ZIP 的 Git blob 仍为 `176f88023962f27c759157f456cb85e0b295b563`，历史锁定 SHA-256 为 `1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`。

## 3. DEV-A1 补丁可恢复性

GitHub main 已读取：
- 路径：`app/versions/6.00.50/DEV-A1/StarJump-6.00.50-DynamicGroups-AB-DEV-A1.patch`
- Git blob SHA：`da8af5212b0f55e1756fa25179eece5bc474f65c`
- 可读文本长度：41,372 字符、766 行
- README/历史实施记录登记的预期 SHA-256：`3fac68ab361b4a02d56bad6ebcc83068159ce150665c25daa6c859748f136184`

该补丁可通过 GitHub 文本接口读取。原始基线 ZIP 与 DEV-A1 补丁因此均有可定位的远端来源；但本批尚未在本地成功应用该补丁，不能声称 DEV-A1 已重建。

## 4. DEV-A2 本体状态

DEV-A2 README 当前仍登记最终清洁归档身份：
- ZIP：2,432,258 bytes；SHA-256 `5c3decb10525091c634d3fc6a6c677c708e4c7e34f8e1e674ce97cbb78735d13`
- PATCH：136,676 bytes；SHA-256 `eb8f95a1919c1815347ae808d207153a5a37800635bd7466f51686801a185868`

本批没有找到与上述身份匹配的 DEV-A2 二进制或 Actions Artifact。上述大小/SHA 仍是历史登记值，不是本批重新取得的文件证据。DEV-A2 客户端实现仍不得标记为源码复核通过。

## 5. 隔离恢复入口

创建独立分支：
- `recovery/starjump-dev-a2-rebuild-bootstrap`
- 初始 workflow commit：`918ab710fee25339d9b67cbd0273e50ac0008938`
- 修正 workflow commit：`a339c51b233cac218155538bc864e935dde8ab03`
- Workflow：`.github/workflows/dev-a2-recovery-bootstrap.yml`

该 workflow 设计为：
1. 校验原始 6.00.50 ZIP SHA-256；
2. 校验 DEV-A1 补丁 SHA-256；
3. 解压原始 ZIP 并定位 Gradle 根目录；
4. 对 DEV-A1 补丁执行 `git apply --check` 与 apply；
5. 执行 DEV-A1 六项 Python unittest；
6. 清除 `__pycache__`/pyc 后打包 DEV-A1 恢复工件并上传 Actions Artifact。

**运行状态：未取得可核验的 workflow run ID、job 日志或新 Artifact；本批没有声称 workflow 已运行或成功。** GitHub 连接当前没有 workflow_dispatch/通用 Actions run 查询能力，commit status 也未返回 checks。workflow 文件已从 recovery 分支回读，但尚未执行验证。

## 6. 本批实际验证与边界

已完成：
- 下载历史 Actions Artifact；记录文件大小与 SHA-256。
- `unzip -t` 对原始源码提取工件 PASS。
- 解压并确认 622 个条目。
- 读取 DEV-A1 补丁全文及 Git blob SHA。
- 在独立 recovery 分支创建并回读恢复 workflow。

未完成：
- 未在本地应用 DEV-A1 补丁；未运行 DEV-A1 六项测试。
- 未重新构建 DEV-A1 ZIP/PATCH。
- 未编写或重建 DEV-A2 APP Kotlin/Room/WorkManager 实现。
- 未运行 Android Gradle、Kotlin/KSP、Room instrumentation、真机或 APP↔Worker E2E。
- 未修改 main 中 APP 业务源码、原始 ZIP、DEV-A1 归档或 DEV-A2 README。
- 未连接真实 D1；未执行 SQL/PRAGMA/DDL/DML；未读取 Secrets/bindings；未部署、未 merge/cherry-pick。

## 7. 风险与下一步

- 当前已经找回可复用的原始 6.00.50 源码提取工件，并确认 DEV-A1 补丁仍可读取；恢复路径比此前更明确。
- 下一步先取得 DEV-A1 recovery workflow 的真实运行结果和 artifact；若无法从当前连接触发/查询，则需在 GitHub Actions 页面手动运行该 recovery workflow。
- DEV-A1 恢复并核验后，再从 DEV-A1 派生新的 DEV-A2 重建版本；严格按历史实施记录与 Worker V2 契约重新实现，生成新的版本标识、ZIP/PATCH 与测试报告。
- 新重建件必须使用新的 SHA-256，不得复用历史 DEV-A2 的旧 SHA，也不得声称与丢失的历史 DEV-A2 字节一致。
- 不覆盖原始 6.00.50、DEV-A1；不将 recovery branch merge 到 main。

## 8. 回滚

本批仅新增恢复辅助 workflow：main 中的手动触发入口可单独删除；独立 recovery 分支上的 push 触发副本也可删除。没有修改 APP 业务源码、原始 ZIP、DEV-A1/DEV-A2 归档或生产环境。


报告补充：已在 main 增加手动触发的恢复 workflow `.github/workflows/dev-a2-recovery-bootstrap.yml`，commit `c31f533414186fe4a399e63e2c02228cb7013641`，blob `935d3f9905a0f06bf8b5651eb357844c0cc2bc63`。workflow 已回读确认包含原始 ZIP/DEV-A1 patch SHA 校验、patch apply、六项 unittest 和 Artifact 上传步骤。它尚未运行，仍无 run ID/日志/artifact。
