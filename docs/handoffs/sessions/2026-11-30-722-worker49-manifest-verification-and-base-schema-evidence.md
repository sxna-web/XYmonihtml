# 第722批会话记录｜SchemaManifest逐项核验与基础业务表证据分层

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-722
- main起始HEAD：`05263d10209bedde4757172ecd75d0f042b3dd09`
- candidate HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：diverged；ahead894/behind654；merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`

## 1. 本批目标
回读第721批manifest与002原始DDL，逐项核验对象定义；补齐GET/ACK/owner-transfer依赖基础表的可信历史schema来源，并区分历史D1快照、历史Worker静态字段清单、candidate migrations与测试fixture。

## 2. 读取文件与来源
- 根目录 `AGENTS.md`、`README.md`、功能基线与权限验收规范、工具可靠性总方案、Batch77准入契约。
- 第721批报告、会话记录、开发进度、最新AI接手卡。
- candidate `APP-GROUP-SYNC-002.sql` blob `6fd62f714d28aa867a55d98aa3f44a57b13db23e`。
- main manifest blob `ddcc850a93360148718866d3ed99dbc50790bfac`。
- candidate mapping migration blob `1a1ce1a24e72021730cf5faf47f5dabe879aac3b`。
- candidate owner-transfer migration blob `1f137060299de621948aa1995bd5fe9560933c61`。
- candidate Protocol66 fixture blob `4c314b57fb107adcc2e9471bbd09ed98616f7695`。
- main历史D1结构快照blob `49f6aebccdf65c6222b3de14c4e69eb22e169b4f`。
- main历史Worker数据库静态字段清单blob `68454271c38c66e1360e4cd97ce222c85824b89f`。

## 3. 实际执行与结果
- 重新读取main/candidate并比较HEAD：完成；candidate仍ahead894/behind654，禁止整体合并。
- manifest JSON解析：PASS。
- 静态对象集合核验：DDL与manifest的4表、4索引、12 triggers名称集合完全一致，无缺失/多余。
- 逐表检查列、PK、NOT NULL、DEFAULT、UNIQUE、FK、CHECK；逐trigger核对目标表、时机和断言：未发现需立即修订manifest的错误。
- 读取2026-11-28用户提供的starjump-staging sqlite_master快照；确认历史app_groups完整字段包含created_at，补充第721批的历史schema证据。
- 读取旧Worker静态清单：18张源码DDL表、22张字段引用表；明确其源于旧Worker blob，不能当作当前candidate完整schema。
- 读取mapping/owner-transfer迁移和fixture：mapping migration 3表、5索引、10 triggers；owner-transfer migration 1表、1索引；fixture显式关闭外键，不具备正式schema证据资格。
- candidate migration目录仅有SYNC-001、SYNC-002、CARD-GROUP-MAPPING-001、CARD-OWNER-TRANSFER-001四份SQL；无003迁移。

## 4. 关键决策
- manifest保持v0.1，不做无实质内容的版本号更新；已核验对象集合一致。
- 历史D1快照只标记为2026-11-28的starjump-staging历史结构，不宣称当前运行时或生产结构。
- 旧Worker字段清单和Protocol66 fixture只作为辅助线索，不作为当前candidate基础schema权威来源。
- 003不存在，B ACK/H2/H3仍blocked；C owner-transfer仍blocked。
- 未获用户授权不改业务源码、DDL、tests或workflow。

## 5. 测试与数据库/部署状态
- GitHub静态读取、JSON解析、对象集合对比：已完成。
- SQLite/Node/Miniflare/workerd/SQL：未执行。
- Cloudflare D1：未连接、未读取、未写入。
- Secrets/bindings：未读取、未修改。
- Worker/APP/API：未修改。
- cherry-pick/merge/deploy：未执行。

## 6. 风险与下一步
- 需要把candidate Worker当前SQL引用列与历史D1快照逐表diff，特别识别历史schema之后的字段变化。
- readiness实现仍须先确保只读检查先于readAppCatalogGenerations的state初始化batch。
- B等待003及稳定hash证据；C等待固定16 binds、双边完整groups snapshot CAS和双边events。
- Batch77 D1 default-deny与候选分支不整体merge规则继续有效。

## 7. 回滚
本批仅文档归档，无数据库/业务代码回滚需求。
