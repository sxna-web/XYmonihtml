# 第687批｜Worker49 动态目录排序 SQL 缺失稳定键与回归测试方案审计

- 日期：2026-11-29
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- Worker.js blob：`8b91ea34c185c80d855fb9670ed21b3e44ef8d2e`
- 测试文件 blob：`709ca3d316a5de69bc0f19b57cbd78fa205aa7de`
- 本批性质：只读静态审计 + 最小修复计划；没有修改业务代码/测试。

## 1. 结论

Worker49 APP Groups V2与legacy查询存在可定位的排序并列缺口。问题不是当前已证明响应乱序，而是SQL的ORDER BY没有覆盖唯一稳定键：当前排序列相同，数据库可以按执行计划/索引/数据布局返回不同顺序。由于代码用查询结果顺序构建Map/数组，这种不确定性会传递到响应目录与节点数组，影响未来任何依赖数组顺序的快照canonicalization。

建议最小修复只补充稳定tie-break键，不改变授权筛选、分组可见性、FREE/CARD语义、generation、节点内容或响应字段。该修复仍需在DEV-A2 hash算法核实后再安排进入实现；本批不单边修改。

## 2. 精确代码位置与缺口

### 2.1 节点查询（V2与legacy共用）

函数：`groupNodeList(db, groupId)`，Worker.js约第5669-5682行。

当前：
`ORDER BY n.name ASC LIMIT 2001`

缺口：
- 同名节点没有唯一tie-break；
- LIMIT 2001后只取前2000条，若第2000/2001名相同，当前截断集合可能随数据库返回顺序变化；
- node_records.id是响应中的稳定node ID，适合作为第二排序键。

候选最小排序：
`ORDER BY n.name COLLATE BINARY ASC, n.id COLLATE BINARY ASC LIMIT 2001`

是否对name使用COLLATE BINARY须与现有SQLite默认排序语义确认；更保守的最小改动可保留`n.name ASC, n.id ASC`。不要按显示名称去重。

### 2.2 Groups V2 public/assigned

函数：`appGroupsForDeviceV2()`，Worker.js约第6144-6157行。

当前排序：
- admin_user_id
- mode优先级 public/assigned
- sort
- created_at

缺口：同管理员同mode、sort和created_at相同的多个group没有group ID最终排序键。

候选：
`..., g.sort ASC, g.created_at ASC, g.id ASC`

### 2.3 Groups V2 CARD映射组

Worker.js约第6168-6189行。

当前排序：
- g.admin_user_id
- g.sort
- g.created_at
- m.card_id

缺口：
- 同一group被多个card映射时，同组行依card_id排列，addGroup再聚合；
- 多个不同group若sort/created_at相同且card_id相同或映射相同，缺group ID tie-break；
- 同组来源card_ids最终另行JS sort，entitlement_ids也另行JS sort。

候选：
`ORDER BY g.admin_user_id, g.sort ASC, g.created_at ASC, g.id ASC, m.card_id ASC, e.id ASC`

注意：最终的card/entitlement provenance数组仍需保持去重、字典序排序；不得把同管理员同组重复映射变成多个目录组。

### 2.4 Groups V2 FREE组

Worker.js约第6200-6207行，以及expired-only/FREE-only分支约第6240-6247行。

当前：
`ORDER BY sort, created_at`

缺口：同一管理员同sort/created_at多个分组没有ID tie-break。

候选：
`ORDER BY sort ASC, created_at ASC, id ASC`

每个管理员全局唯一FREE组的产品规则不等于SQL可以省略ID排序键；仍应使用确定性顺序。

### 2.5 V2 tombstones

函数：`appCatalogV2Response()`，Worker.js约第6017-6037行。

当前：
`ORDER BY e.admin_user_id, e.generation`

缺口：同一管理员同generation多个墓碑事件无最终event_id排序键。

候选：
`ORDER BY e.admin_user_id ASC, e.generation ASC, e.event_id ASC`

event_id是事件唯一身份；不改变tombstone筛选和supersede逻辑。

### 2.6 Legacy groups路径

Worker.js约第6362-6374行：
- 当前按admin、mode优先级、sort、created_at；
- 应追加`g.id ASC`，避免legacy响应也有不确定排序。

Worker.js约第6401-6407行：
- FREE组当前按admin、sort、created_at；
- 应追加`id ASC`。

CARD查询位于约第6419-6440行，与V2相同，应追加group ID、card ID、entitlement ID稳定排序键。

说明：legacy不返回V2 tombstones，但与V2共享节点查询函数。

## 3. groupMap与数组构建行为

- V2以`admin_user_id + ':' + group.id`作为Map key，避免跨管理员同ID误合并。
- public/assigned、CARD、FREE分阶段读取并调用addGroup；Map保留首次插入顺序。
- card_ids和entitlement_ids随后调用JS默认sort，来源数组顺序已稳定。
- groups本身未在组装完成后做统一显式sort；因此各SQL排序是响应顺序的重要来源。
- catalogs按admin ID排序；每个catalog的groups通过filter从groups数组保留相对顺序。
- nodeList直接沿SQL结果顺序输出，且2000条上限使并列排序缺口还影响截断边界。

## 4. 现有测试覆盖与缺口

已存在：
- FREE-only V2返回独立管理员catalog/generation；
- tombstone只返回给定未ACK事件，并检查supersede条件；
- 2001节点时只返回2000且nodes_complete=false；
- CARD映射、FREE、跨管理员授权等业务边界覆盖；
- ACK重复重放、100/101边界与混合批次断言失败测试。

尚未发现针对以下情况的专门测试：
1. 同名节点不同ID时响应节点顺序稳定；
2. 同名节点达到2001条边界时，截断后的前2000个ID稳定；
3. 同管理员同mode/sort/created_at多个group时，group ID排序稳定；
4. CARD多个group具有相同排序值时，group ID稳定，card/entitlement来源数组仍去重排序；
5. 多个同管理员同generation tombstone时按event_id稳定；
6. legacy groups/free/CARD相同排序值时稳定；
7. 对V2与legacy共用groupNodeList的行为分别断言。

现有mockDb能记录SQL文本与按固定fixture返回结果，但若fixture本身固定顺序，单靠断言响应当前顺序不能证明数据库真实排序。建议测试检查SQL ORDER BY包含唯一tie-break，并使用相反输入顺序fixture验证应用层不自行假定输入顺序；真实SQLite/D1排序行为仍需在真实兼容运行时验证。

## 5. 建议的最小实施顺序（待审批/待DEV-A2源码核验）

1. groupNodeList追加`n.id ASC`。
2. V2 public/assigned、CARD、FREE与legacy public/assigned、CARD、FREE查询追加group ID稳定键。
3. CARD查询追加card_id与entitlement_id作为后续唯一排序键。
4. tombstone查询追加event_id。
5. 新增针对上述每条SQL的排序回归测试；不要改现有授权测试语义。
6. 运行完整Worker integration与`node --check`，再创建候选分支CI。
7. CI通过后保持PR draft，不merge、不部署，等待APP hash canonicalization与双端协议确认。

## 6. 影响、兼容、回滚与风险

- 预期影响：只改变排序键相同记录的返回顺序；不改变记录集合、授权范围、generation或删除时点。
- 兼容性：HTTP schema不变；legacy与V2仍返回同样字段；APP若错误依赖旧的非确定并列顺序，排序变化可能改变本地列表显示次序，需确认APP是否按sort/name/ID自身排序。
- 数据库：只改SELECT ORDER BY，不涉及DDL/DML或持久化数据。
- 回滚：逐条撤销新增ORDER BY tie-break与对应测试即可。
- 风险：APP本地排序规则尚未从DEV-A2源码核验；hash canonicalization未冻结；不能声称稳定排序修复已实现。
- 安全：不改变管理员隔离、FREE/CARD授权、过期处理、ACK scope、节点原始记录或墓碑语义。

## 7. 本批验证边界

- 已完成：读取当前main必读协作文档与第686批草案；重新核对分支HEAD；静态读取候选Worker.js及integration test；定位SQL原文与已有测试位置。
- 未执行：Node integration、node --check、新CI、真实SQLite/D1、Worker runtime、Android Gradle/Room/真机、Staging/生产。
- 未修改业务代码、测试、DDL/DML、Secrets/bindings；未部署/merge。
- DEV-A2 ZIP/PATCH本体仍未取得可读源码；本批未下载/解压/复算SHA。
- 下一步：先核验DEV-A2是否有新的可读源码线索；源码仍不可读时，可继续准备排序测试的精确断言补丁，但不得宣称已验证APP本地排序或hash兼容。
