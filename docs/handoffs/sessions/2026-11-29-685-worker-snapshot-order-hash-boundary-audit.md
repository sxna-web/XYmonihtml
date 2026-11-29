# 第685批会话记录｜Worker49 V2快照响应字段、排序稳定性与哈希输入边界审计

- 日期：2026-11-29
- Worker候选分支 HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- 本批性质：只读静态审计，无业务代码/测试/DDL修改。

## 执行步骤

1. 读取 main 的 AGENTS、README、功能基线、开发进度、最新接手卡、工具可靠性总方案和第684批报告。
2. 重新获取分支列表，确认 Worker 候选分支 HEAD 未变化。
3. 从候选分支读取 Worker.js 与 integration test；确认本批审计对象确实来自 Worker 候选分支，而非 main 的旧文件。
4. 从 main Git tree 核对 DEV-A2 目录：仅 README，无 ZIP/PATCH blob。
5. 定位并读取 stableJson、groupNodeList、appCatalogV2Response、appGroupsForDeviceV2、appGroupsAckForDevice 代码。

## 主要发现

- V2响应由 schema_version、snapshot_complete、server_time、catalogs、tombstones及entitlement/card readiness metadata组成。
- catalog group含稳定ID/管理员/名称/mode、CARD关联ID、nodes与nodes_complete；node包含source_name/id/name/protocol/server/port/uri/tier。
- tombstone含event_id/admin/generation/resource_type/group_id/node_id/created_at/delete_after。
- Worker目录管理员排序已明确；groups、nodes、tombstones存在排序并列时缺少最终唯一tie-break。
- server_time动态变化；entitlement元数据与完整性标记是否进入摘要尚未冻结。
- stableJson递归排序对象键、保留数组顺序；本轮未发现它用于catalog snapshot或ACK result hash。它不能作为APP canonicalization证据。
- Worker ACK仍只校验64位hex，不重算摘要内容。
- 建议后续采用显式版本化字段白名单projection、稳定复合数组排序、snapshot/event result域分离；这些均为建议，未实施/冻结。

## DEV-A2证据边界

main 的 `app/versions/6.00.50/DEV-A2/` 仍只有README；没有ZIP/PATCH可读blob。未下载/解压二进制、未复算SHA-256。没有据此推断用户未上传，也没有要求重复上传。

## 验证边界

- 已做：GitHub文件/树读取、候选Worker静态源码审计。
- 未做：Node integration、node --check、新CI、Android Gradle、Room instrumentation、真机、真实D1、Worker runtime、Staging/生产。
- 无业务代码、测试、DDL/DML、Secrets/bindings修改；未部署/merge。

## 下一步

先取得/读取DEV-A2实际Kotlin源码中snapshot/result hash生成、ACK DTO与本地状态确认代码；若仍不可读，不猜测实现。源码到位后建立APP/Worker固定向量，明确字段projection、数组排序、server_time排除、generation/provenance语义和event result独立域。
