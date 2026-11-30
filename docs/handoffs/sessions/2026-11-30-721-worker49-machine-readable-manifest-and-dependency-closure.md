# 第721批会话记录｜机器可读Schema Manifest与业务依赖闭包

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-721
- main起始HEAD：`27c8688f3e9b450b5eb591b8517af3be9aa59cf6`
- candidate HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：diverged；candidate ahead894/behind649；merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`

## 1. 目标
把第720批schema manifest转为机器可读JSON草案，并对GET V2、ACK、owner-transfer的实际SQL表依赖逐项闭包。

## 2. 读取证据
- main：AGENTS、README、功能基线、工具可靠性总方案、Batch77、最新接手卡、第720批报告/会话、开发进度。
- candidate Worker.js blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`
- candidate 002 blob：`6fd62f714d28aa867a55d98aa3f44a57b13db23e`
- candidate APP-CARD-GROUP-MAPPING-001 blob：`1a1ce1a24e72021730cf5faf47f5dabe879aac3b`
- candidate APP-CARD-OWNER-TRANSFER-001 blob：`1f137060299de621948aa1995bd5fe9560933c61`
- candidate owner-transfer plan blob：`c44bba356e4f4f41aed4ab167f590b583c33a511`
- candidate owner-transfer adapter blob：`66c28fbb07abf9f9c6867f09e1dfd1719860b870`
- Batch77 read-only schema inventory SQL blob：`4be146603811ce89ce36f4ed02ca1cbcfeae5b28`（未执行）。

## 3. 新增文件
- `tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.1.json`：机器可读JSON manifest draft，候选静态契约，非生产schema证明。
- 本批审计报告：`docs/audits/StarJump_Worker49第721批机器可读SchemaManifest与业务依赖闭包审计_2026-11-30.md`。

## 4. 新发现与闭包
- GET V2实际依赖entitlements/cards/free grants/groups/group members/admin app perms/card mappings/group sources/subscription sources/node records/source approvals，以及四张catalog/sync/ACK表；token verifier还有密钥配置依赖。
- GET的app_groups查询使用SELECT *；仅列Worker已明确引用字段仍不足以代表完整row schema。
- CARD mapping在当前GET handler是optional path；缺表会设置card_groups_error。若验收要求CARD目录完整，不能把这种fallback视为完整ready。
- ACK依赖entitlements/free grants/catalog state/events/device sync state/ACK表；先调用会batch INSERT state的readAppCatalogGenerations。
- owner transfer依赖11张表；当前只检查表名，plan匿名bind规模10+8E+5M，未读取old/new全量groups，且只刷新old owner mapping关联group。
- 002 manifest包含4表、4显式索引、12 triggers；003仍不存在。

## 5. 本批实际验证
- GitHub源码/迁移文件读取：完成。
- JSON manifest写入：工具返回commit，待回读核验。
- 未运行JSON parse、Node、SQLite、Miniflare、workerd或SQL。
- 未连接/读取/写入真实D1。
- 未修改业务源码/DDL/test/workflow/Secrets/bindings。
- 未merge/cherry-pick/deploy。

## 6. 风险与后续
- Worker引用列清单不等于完整基础表schema；需要可信完整CREATE TABLE或经批准的只读schema inventory。
- 触发器SQL digest未生成，避免伪造。
- H3跨重启result_hash稳定性未证实。
- 下一批先回读并验证JSON文件，再补齐基础业务schema证据；任何候选代码/test实施须先获得用户明确授权。
- Batch77 D1 default-deny继续，OS级禁网环境缺失时不启动Miniflare/workerd。
