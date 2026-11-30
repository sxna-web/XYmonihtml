# 第735批会话记录｜DEV-A1恢复工件核验与DEV-A2重建准备

日期：2026-11-30  
用户动作：用户确认已点击手动恢复工作流。  
仓库：`sxna-web/XYmonihtml` / main

## 1. 本批目标

取得用户触发的DEV-A1恢复工作流结果，确认源码是否真实生成、补丁是否应用成功、六项回归测试是否通过，并确定DEV-A2下一步。

## 2. 实际操作与结果

### 2.1 GitHub Actions
- 查询main工作流运行列表，找到Run `46362492204`。
- URL：https://github.com/sxna-web/XYmonihtml/actions/runs/46362492204
- Event `workflow_dispatch`，branch `main`，结论 `success`。
- Job ID `141660576548`，job `rebuild-dev-a1`，结论 `success`。
- 下载Artifact ID `15351530659`，名称 `StarJump-6.00.50-DEV-A1-Recovered-Source`。

### 2.2 文件核验
- 外层Artifact：2,245,567 bytes；SHA-256 `194d64cf90ae265f70ce59efc40387fba647491403bfd183d90cda1c5c95a69f`；ZIP测试通过。
- 内层DEV-A1源码ZIP：2,375,001 bytes；SHA-256 `aec684469db825c323fc90851b386a4c9530e24f3215e69996065c3cdc1d361c`；ZIP测试通过。
- 源码目录：`/mnt/data/starjump-rebuild/dev-a1-src`。
- Workflow日志证实原始基线SHA和DEV-A1补丁SHA校验通过、`git apply --check`通过、实际应用补丁成功。
- Workflow执行六项Python unittest：6/6 PASS。
- 当前容器再次运行：`python3 -m unittest discover -s app/versions/6.00.50/dev-a1-tests -v`，6/6 PASS，退出码0。

### 2.3 重新核对DEV-A2历史资料
读取：
- 第664批DEV-A2动态同步会话记录；
- 第666批DEV-A2清洁归档、expiry scope与ACK会话记录；
- 第671批token transport安全评估；
- DEV-A2 APP动态同步实施记录与归档README；
- APP↔Worker49 V2协议逐字段核对；
- 第695批H3持久化证据缺口审计；
- 根目录AGENTS、功能基线、工具可靠性总方案、总进度和最新接手卡。

结论：可用历史规格指导重建，但文档不等于DEV-A2源码。第695批明确H3 result_hash跨重启持久化没有源码证据；第671批指出token query transport和canonical hash仍需解决/核验。

## 3. 状态

- DEV-A1恢复副本：已生成、已下载、ZIP完整性通过、六项测试通过。
- 历史DEV-A1 ZIP字节身份：未声称恢复为原历史ZIP；本次为基线+patch重新打包的新副本。
- DEV-A2：尚未重建、尚未测试。
- Android Gradle构建/Room真机/APP↔Worker端到端：未执行。
- Worker候选分支：未修改；真实D1/Secrets/deploy/merge：均未操作。

## 4. 风险与下一步

1. 以`/mnt/data/starjump-rebuild/dev-a1-src`作为隔离基线，先制作DEV-A2文件级实施计划。
2. 按模块分批实现协议DTO/parser、Room v10 schema/migration/DAO、原子快照同步、墓碑清理、ACK outbox、WorkManager与触发器。
3. 必须补足snapshot/result hash canonicalization固定向量，以及H3 result_hash持久化/重启恢复测试。
4. 评估token从URL query迁移至安全传输的双端兼容设计；不得只改APP或只改Worker。
5. 每阶段运行对应Python/SQLite/Kotlin测试；完成后生成新的DEV-A2 ZIP/PATCH并登记新的SHA。
6. 完整Gradle构建、Room instrumentation、真机和真实APP↔Worker联调仍须单独执行；真实D1保持default-deny。

## 5. 回滚

本批未修改任何APP/Worker业务源码、DDL、原始ZIP或DEV-A1归档；仅产生恢复Artifact和本地恢复副本。文档归档如有错误可单独revert本批文档提交。Artifact下载链接有30天保留期限。
