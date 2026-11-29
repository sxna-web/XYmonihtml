# 第686批会话记录｜APP/Worker哈希固定向量协议草案与测试矩阵

- 日期：2026-11-29
- 本批状态：PLANNED / 文档草案；未冻结、未编码、未测试。
- 目标：在DEV-A2实际Kotlin源码不可读的情况下，先形成H1/H2/H3三类摘要的语义边界与双端固定向量验收矩阵，避免猜测canonicalization。

## 读取与核验

- 已读取AGENTS、README、功能基线、开发进度、最新接手卡、可靠性总方案、第685批报告及会话记录。
- 已读取DEV-A2实施记录与APP↔Worker V2/ACK逐字段核对文档。
- main当前起始HEAD：`296cca35c7c7c6b37ed28bdbd25d6df3b726b580`。
- Worker候选HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`。
- DEV-A2实施记录描述了Room commit后generation ACK、墓碑清理后event ACK，但没有提供可复核Kotlin canonicalization源代码。DEV-A2归档目录README记载待上传产物身份；本批未读取ZIP/PATCH bytes或复算SHA，不能推断用户本地/其他渠道是否已有材料。

## 本批交付

- 区分H1目录内容摘要、H2代次提交回执、H3墓碑事件结果摘要。
- 提出版本化字段白名单、域分离、稳定数组排序、UTF-8/Unicode/数字/null规范等待冻结项。
- 建立V01-V24固定向量测试矩阵，覆盖空目录、FREE/CARD、多管理员同名组、同名节点、排序并列、动态server_time、generation变化、不完整快照、Unicode、墓碑期限、手动节点隔离、ACK重放与100/101边界。
- 未生成伪造的canonical bytes或SHA-256期望值；必须等算法冻结后由APP/Worker独立实现生成黄金向量。

## 决策

- 不对整个HTTP envelope求hash。
- 不把Worker stableJson helper当作APP hash规范。
- 不将H1/H2/H3混为一个摘要。
- 不冻结generation/provenance字段纳入规则；列为双端评审项。
- 不实施异hash409或Worker排序业务代码修改，直到DEV-A2源码与协议确认。

## 测试/环境边界

- 本批只有文档级静态设计，无Node/Android/Room/D1/Worker runtime测试，无新CI。
- 未修改业务代码、测试、DDL/DML、Secrets/bindings；未部署/merge。
- 回滚：仅文档提交可revert。

## 下一步

先获得可读DEV-A2 Kotlin hash生成、ACK DTO、Room提交与本地pending状态代码；按本批V01-V24生成真实golden vectors。若源码仍不可读，保留BLOCKED状态，不要求重复上传已存在材料，不宣称hash互操作已验证。
