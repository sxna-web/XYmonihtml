# 第769批｜H1字段Schema与Worker响应一致性审计

日期：2026-11-30  
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-769  
归档分支：main  
状态：H1_SCHEMA_ALIGNED / OFFICIAL_SCHEMA_VALIDATION_PASS / H1_NOT_FROZEN

## 1. 审计范围

只读核对Worker49 APP Groups V2真实响应构造、APP候选StarJumpCatalogV2 parser/Planner、H1候选字段白名单、H1/H3 hash vector schema与pending fixtures。修订协议schema、pending fixtures和官方验证器；未修改Worker业务路由、APP业务代码、Room、真实数据库或部署配置。

Worker候选：feature/starjump-worker-dynamic-groups-ab  
APP候选：feature/starjump-app-dev-a2-rebuild  
协议/Schema归档：main

## 2. 源码证据

### 2.1 Worker49响应结构

- appCatalogV2Response为每个admin构造catalog：admin_user_id、generation、groups；顶层另有schema_version、snapshot_complete、server_time、catalogs、tombstones和metadata。
- groupNodeList实际返回source_name、id、name、protocol、server、port、uri、tier；SQL当前按name ASC、id ASC排序，最多取2001行并在超过2000时标记nodes_complete=false。
- Worker组对象包含id、admin_user_id、name、mode、locked=true、free=(mode==='free')、card_ids、entitlement_ids、nodes、nodes_complete。
- Worker当前支持group mode：public、assigned、card、free。FREE路径生成free=true且card_ids/entitlement_ids为空。
- Worker会排序card_ids与entitlement_ids；groups数组仍受SQL/Map插入顺序影响，nodes数组按name/id输出。H1必须自己按group ID/node ID排序，不能直接hash HTTP响应数组顺序。
- Worker stableJson只有订阅同步stage payload路径使用；没有在appCatalogV2Response或H1计算路径调用。它只做对象键排序并保留数组顺序，不能作为已实现RFC8785/JCS或H1证据。
- 当前Worker49没有H1 canonicalizer/SHA业务调用链；当前APP候选也没有H1 canonicalizer/SHA业务调用链。

### 2.2 APP parser/Planner边界

- StarJumpCatalogV2 modes明确包含public/assigned/free/card。
- APP parser强制locked=true、free==(mode=="free")；admin/group/node ID符合[A-Za-z0-9_-]{1,80}；port若非null必须在1..65535；uri必须为非空string。
- RemoteNode DTO允许name/protocol/server/source_name/tier为string/null；SnapshotApplyPlanner进一步拒绝非null但空白的name/protocol/server，并校验protocol/host/port与URI解析结果一致。
- H1候选payload字段白名单与Worker group/node字段对应；排除server_time、tombstones、metadata、snapshot/nodes completeness gates、外层envelope。

## 3. 原Schema发现的问题

原hash-vector schema存在与真实Worker/APP约束不一致：
1. group.mode enum遗漏free，尽管Worker与APP parser都支持free。
2. locked允许false，但APP parser拒绝false，Worker固定输出true。
3. free与mode之间没有一致性约束。
4. port允许0及大于65535的数值，与APP parser/planner的1..65535冲突。
5. node.name schema要求非null string，而APP DTO允许string/null。
6. node.uri schema允许null，而APP parser要求必需非空字符串。
7. admin/group/event ID与device ID schema过宽，没有完全对齐APP/Worker ID格式。
8. H1-01..04部分URI与metadata不匹配或不在Worker当前支持协议中：H1-02的vless://b缺主机且与server/port冲突；H1-03使用custom://并有空node name，不能通过当前Worker49/APP parser/Planner。
9. 原官方验证器只校验schema fixture结构，不检查H1 root/group admin scope、重复group/node身份、原始整数词法和当前Worker支持的URI scheme。

## 4. 本批修订

### 4.1 Schema

文件：docs/protocols/app-groups-v2/hash-vectors/vector.schema.json

- mode enum补齐public/card/assigned/free。
- locked固定const true。
- 增加free与mode交叉约束。
- port收紧为1..65535/null。
- node.name改为string/null。
- node.uri改为必需非空、无空白string。
- root/group admin、H3 admin/event使用ID pattern；H3 device_id收紧为8..80字符。
- 修正JSON Schema non-whitespace regex转义；此前错误的双重反斜杠导致URI pattern拒绝合法URI，已由后续run捕获并修复。

### 4.2 H1 fixtures

- H1-01..04调整为Worker49当前支持的VLESS URI形态，fragment与node.name一致，host/port与URI一致。
- H1-03保留NFD Unicode、percent-encoded URI路径/fragment和null source_name覆盖。
- 新增pending H1-05：FREE组，mode=free、locked=true、free=true、card_ids/entitlement_ids为空。
- H1-01..05全部保持pending_cross_implementation；未写canonicalization_version、expected_canonical_bytes_hex或expected_sha256。

### 4.3 官方验证器

文件：tools/protocol_validation/app_groups_v2/validate_schemas.py

- fixture数量改为8项H1/H3 + 7项H2。
- 新增H1语义检查：root/group admin scope一致、group/node ID唯一、generation必须是Python JSON整数且处于JS safe range、locked/free语义、port范围、URI无空白且scheme属于Worker49当前支持集、protocol与URI scheme一致、UTF-8严格编码。
- 新增4项H1语义负向变异：group admin scope mismatch、generation=7.0、unsupported custom scheme、duplicate node ID。
- 保留11项JSON Schema负向变异检查。

## 5. 官方验证结果

- Actions Run #15：46449965754，commit a3fd592740e614efde84d2fae2bb5b02053a3de1，SUCCESS。
- Draft 2020-12 meta-schema：2/2 PASS。
- H1/H3 8项 + H2 7项，共15/15 fixtures PASS。
- JSON Schema负向变异：11/11 PASS。
- H1语义负向检查：4/4 PASS。
- 所有fixture仍为pending_cross_implementation。此结果不代表APP/Worker canonicalizer、JCS/SHA跨端字节互操作已实现或通过。

早期失败记录：
- Run #10 46449049137：旧数量预期与新增H1-05不匹配。
- Run #13 46449227722：non-whitespace regex被双重转义，合法URI被拒绝。
- Run #14 46449393493：修正regex后schema与fixture通过。
- Run #15 46449965754：加入H1语义验证后最终通过。

## 6. 仍然阻塞H1冻结的实现缺口

1. APP与Worker均无H1 canonicalizer和SHA业务调用链；stableJson不是H1/JCS实现。
2. H1 canonical JSON/JCS profile仍未双端冻结：domain separation、profile version、对象序列化、数字序列化、UTF-8、Unicode surrogate、null/缺失和集合排序仍需双端逐字节验证。
3. Worker readAppCatalogGenerations将current_generation直接Number(...)，没有Number.isSafeInteger/非负safe integer fail-closed检查。
4. APP-GROUP-SYNC-002.sql的current_generation仅CHECK >=0，event generation仅CHECK >0；没有JS safe integer上界。触发器以current_generation+1分配generation，可能跨过2^53−1。
5. APP parser拒绝非整数词法、超JS safe integer；Worker generation读取/分配必须补齐安全边界，否则Worker可能返回被JS Number舍入的generation，APP拒绝或H1身份不稳定。
6. H2 receipt、H3 cleanup/ACK仍缺完整APP/Worker实现、Room原始canonical bytes outbox、跨进程SelectionCoordinator与strict Chain BLOB scanner等先前阻塞。

## 7. 下一步

优先批次770：只在Worker候选分支为catalog generation建立safe-integer fail-closed边界：
- readAppCatalogGenerations拒绝非整数/负数/超JS safe integer。
- generation分配trigger在current_generation达到MAX_SAFE_INTEGER时ABORT；event/current state约束同步上限。
- 为MAX_SAFE_INTEGER、MAX_SAFE_INTEGER+1、数据库溢出、批量事务回滚增加isolated SQLite/Worker adapter tests。
- 确认generation拒绝时业务资源变更与catalog event在同一事务中回滚；不能出现资源变了但generation/event未变。
- 不连接真实D1，不执行生产SQL/PRAGMA/DDL/DML，不部署。

完成generation安全门禁后，才能进入H1 canonicalizer实现设计；APP/Worker canonical bytes逐字节相同、SHA一致且双端证据齐全前，H1仍不得verified，H2不得提交，不得启动H3 cleanup。
