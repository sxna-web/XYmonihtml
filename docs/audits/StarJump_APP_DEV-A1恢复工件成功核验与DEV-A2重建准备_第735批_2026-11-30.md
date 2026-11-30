# 第735批｜DEV-A1源码恢复成功与DEV-A2重建准备

日期：2026-11-30  
仓库：`sxna-web/XYmonihtml`  
APP基线：6.00.50 DEV  
范围：只恢复DEV-A1工作副本并核验；不实施DEV-A2业务改动。

## 1. 用户操作与Actions结果

用户已点击main分支手动工作流 `.github/workflows/dev-a2-recovery-bootstrap.yml` 的 Run workflow。

- Workflow run：`46362492204`
- Run URL：https://github.com/sxna-web/XYmonihtml/actions/runs/46362492204
- Event：`workflow_dispatch`
- Branch：`main`
- Head SHA：`f5d3fc98d7f6d0a0944be81bf0cee30d574ce535`
- Conclusion：`success`
- Job：`rebuild-dev-a1` / job ID `141660576548`
- Artifact：`StarJump-6.00.50-DEV-A1-Recovered-Source`
- Artifact ID：`15351530659`
- Artifact size：2,245,567 bytes
- Artifact SHA-256：`194d64cf90ae265f70ce59efc40387fba647491403bfd183d90cda1c5c95a69f`

## 2. 恢复过程验证

Workflow日志确认：
1. 原始6.00.50源码ZIP SHA-256与锁定值匹配。
2. DEV-A1补丁SHA-256与仓库历史值匹配。
3. `git apply --check` 成功。
4. 对隔离副本实际应用DEV-A1补丁。
5. `python3 -m unittest discover -s app/versions/6.00.50/dev-a1-tests -v`：6/6 PASS。
6. 生成恢复后的DEV-A1源码ZIP并上传Artifact。

下载到当前工作容器后复核：
- 外层Artifact ZIP：2,245,567 bytes；SHA-256 `194d64cf90ae265f70ce59efc40387fba647491403bfd183d90cda1c5c95a69f`；`unzip -t` PASS。
- 内层源码ZIP：`StarJump-6.00.50-DynamicGroups-AB-DEV-A1-recovered.zip`；2,375,001 bytes；SHA-256 `aec684469db825c323fc90851b386a4c9530e24f3215e69996065c3cdc1d361c`；`unzip -t` PASS。
- 在恢复源码目录本地再次运行六项测试：6/6 PASS，退出码0。

**身份边界：** 这是从已校验的原始6.00.50基线 + 仓库可读DEV-A1补丁重新生成的DEV-A1恢复副本，不冒充此前遗失的DEV-A1 ZIP字节身份。它不是DEV-A2。

## 3. DEV-A2重建所依据的历史规格

已重新读取第664/666/671/695批资料及DEV-A2实施记录、归档README、Worker49 V2协议审计。DEV-A2目标包括：
- groups schema V2严格解析、snapshot completeness与last-known-good；
- Room v10增量迁移、管理员作用域远端group/node映射、generation与tombstone；
- 完整快照原子事务提交，提交后applied-generation ACK；
- 24小时清理、精确管理员/资源隔离、手动节点保护；
- FREE领取、CARD多授权、过期entitlement scope与ACK分批；
- WorkManager周期/恢复同步及前台、激活、FREE领取触发；
- generation回退/同代内容冲突拒绝覆盖。

历史DEV-A2 ZIP/PATCH SHA仅是历史归档目标，不能用于新重建文件。新重建必须生成新的SHA并重新测试。

## 4. 当前判断与下一步

- DEV-A1恢复：**已测试**（GitHub Actions + 本地六项测试）。
- DEV-A2业务实现：**尚未重建**。
- 历史DEV-A2实现文档没有提供全部Kotlin源码、Room实体字段与H3持久化ACK摘要实现细节；第695批已明确H3跨进程稳定摘要证据缺口。
- token仍在URL query传输的安全问题、snapshot/result hash canonicalization互操作问题、H3 result_hash持久化问题，均须在DEV-A2源码实现/核验阶段单独解决或保持阻塞；不得只依据旧文档宣称闭环完成。
- 完整Gradle构建、Room instrumentation、真机、APP↔Worker真实端到端均未执行。
- 未连接真实D1，未执行SQL/PRAGMA/DDL/DML；未读取Secrets/bindings；未部署、未merge、未cherry-pick。

## 5. 保护与回滚

本批没有修改原始6.00.50 ZIP、DEV-A1归档、DEV-A2目录、APP业务源码、Worker业务源码或DDL。只增加本批报告/会话/进度/接手记录。恢复Artifact保留30天，需在到期前保留独立备份。

下一批先以恢复的DEV-A1源码为独立工作副本，逐项实施DEV-A2；先提交影响分析与模块文件计划，分阶段增加测试，不直接把文档摘要当作源代码规格。任何候选代码都不得覆盖原始/DEV-A1或进入生产。
