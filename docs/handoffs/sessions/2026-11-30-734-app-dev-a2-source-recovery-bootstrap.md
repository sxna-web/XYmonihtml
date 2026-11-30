# 第734批会话记录｜APP DEV-A2 源码恢复路径与隔离重建入口核查

日期：2026-11-30  
仓库：`sxna-web/XYmonihtml`  
APP 基线：6.00.50 DEV

## 用户目标
用户没有 DEV-A2 ZIP/PATCH，要求继续恢复/重建；不再让用户上传不存在的文件，不把历史实施报告冒充源码。

## 本会话实际操作
1. 重新读取 main 的 `AGENTS.md`、README、功能基线、最新接手卡、工具可靠性方案、DEV-A1/DEV-A2 README、DEV-A1/DEV-A2 实施记录和相关历史会话。
2. 从历史 Actions run `46250684161` 下载 Artifact `15305393954`（`StarJump-6.00.50-Source-Extracted-ReadOnly.zip`）。
3. 在工作容器核验工件：2,317,256 bytes；SHA-256 `40f91b3731832441859f333fda075dac769318c0dba2a2ec7b3adc9be2121347`；`unzip -t` PASS；解压条目 622。确认其是原始 6.00.50 DEV 提取工件，不是 DEV-A1/DEV-A2。
4. 读取 DEV-A1 patch：Git blob `da8af5212b0f55e1756fa25179eece5bc474f65c`；41,372 字符、766 行；历史登记 SHA-256 为 `3fac68ab361b4a02d56bad6ebcc83068159ce150665c25daa6c859748f136184`。
5. 创建隔离分支 `recovery/starjump-dev-a2-rebuild-bootstrap`，初始提交 `918ab710fee25339d9b67cbd0273e50ac0008938`；随后修正恢复 workflow，提交 `a339c51b233cac218155538bc864e935dde8ab03`。
6. 回读 workflow 文件确认内容。它会校验原始 ZIP 与 DEV-A1 patch SHA、apply DEV-A1 patch、运行六项 unittest、上传 DEV-A1 recovery artifact。

## 本批成功
- 原始 6.00.50 历史源码提取工件找回并验证。
- DEV-A1 patch 的 GitHub 路径、blob SHA、文本内容可读取。
- 隔离 recovery workflow 已写入独立分支并回读。

## 本批失败/未完成
- GitHub 连接没有可用的 workflow_dispatch/通用 Actions run 查询动作；push 后没有取得可核验 run ID、job log 或 Artifact。
- 因而本地尚未应用 DEV-A1 patch，未运行 DEV-A1 测试，未重建 DEV-A1 ZIP。
- 未开始 DEV-A2 Kotlin/Room/WorkManager 重建。
- DEV-A2 历史二进制仍未找到；历史 SHA 仅作目标身份记录，不作本批二进制证据。

## 状态边界
- APP 原始基线源码：历史 Actions 工件已恢复、ZIP integrity PASS。
- DEV-A1：补丁可读，但尚未本地 apply/测试。
- DEV-A2：源码不可读、需重建。
- Worker/D1：本批未改动；真实 D1 未连接、未执行 SQL。
- Secrets/bindings：未读取。
- 部署/PR merge：未执行。

## 下一会话第一优先
1. 通过 GitHub Actions 页面运行 `recovery/starjump-dev-a2-rebuild-bootstrap` 分支的 `DEV-A2 Recovery Bootstrap` workflow，取得 DEV-A1 recovery artifact。
2. 下载 artifact，核对 workflow 输出的 SHA/size，解压并运行六项 DEV-A1 unittest；确认 DEV-A1 文件树。
3. 从已核验 DEV-A1 分支/工作树创建独立 DEV-A2 rebuild；按第664/666批历史记录与 Worker V2 实际字段契约重新实施。
4. 新重建 ZIP/PATCH 使用新 SHA，不能冒用历史 DEV-A2 SHA。
5. 完成后更新进度与接手卡；不 merge recovery branch，不连接真实 D1，不部署。

## 回滚
只删除独立 recovery 分支即可撤销恢复 workflow；main 的业务源码、原始 ZIP、DEV-A1/DEV-A2 归档均未修改。


## 追加｜main 手动恢复入口
- 为避免 GitHub App 提交不触发 push workflow，已在 main 新增手动触发 workflow：`.github/workflows/dev-a2-recovery-bootstrap.yml`。
- commit `c31f533414186fe4a399e63e2c02228cb7013641`；blob `935d3f9905a0f06bf8b5651eb357844c0cc2bc63`；回读确认手动触发、SHA 校验、DEV-A1 patch apply、六项 unittest、Artifact upload 均存在。
- 尚未运行；需在 GitHub Actions 页面手动点击 Run workflow。未把未运行状态写成成功。
