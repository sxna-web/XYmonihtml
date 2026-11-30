# 第777批会话记录｜Room原子应用事务边界与备份恢复兼容设计

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-777
- 状态：DESIGN_ONLY / ROOM_WRITE_NOT_STARTED / H1_NOT_FROZEN
- APP候选HEAD：8708871cb6cd62d7da1f7b5a761d8e13a46c1fd1；Run #157 SUCCESS。
- Worker候选HEAD：7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f；Run #328 SUCCESS。

## 开始前核查
已读取第774批设计、第776批报告/会话、Run #157 candidate artifact、ProxyGroup/ProxyEntity/DAO/SagerDatabase、GroupManager/ProfileManager/RawUpdater、BackupFragment、ActivationActivity/DataStore、AndroidManifest、PublicDatabase/KeyValuePair。

## 本批结论
1. 形成Room原子应用事务边界：事务外strict credential/fetch/parse/Planner/H1；事务内重验ownership、insert/update local groups/nodes/maps、persist real server tombstones、最后写H2 receipt；任何异常整批回滚。
2. 明确不复用RawUpdater的displayName匹配和缺失节点删除逻辑；只按显式remote ID map更新；缺失节点保留，不删除手动/其他来源/其他admin数据。
3. 发现当前ownership store仅返回key集合，未来apply仍需完整localGroupId/localProxyId映射和本地group/proxy关系核验；建议轻量projection避免反序列化ChainBean BLOB。
4. 发现BackupFragment旧profile backup import会reset proxy_entities/proxy_groups；remote map因FK级联丢失，但sync_state/pending/outbox可能残留；starJumpRemote未进入ProxyGroup序列化格式。禁止按name/URI重认领。
5. 发现ActivationActivity私有deviceId()从SharedPreferences生成并apply写入；组件存在:bg多进程，Coordinator尚无统一device identity provider。建议使用PublicDatabase现有KeyValuePair事务化get-or-create，无新增schema。
6. 对旧profile backup恢复提出A阻止旧profile reset（允许rules/settings）和B完整保留远端数据+ID remap两方案；未获用户决策前不改BackupFragment。
7. Room v11现有表理论上支持基础group/node/map/H2 receipt写入；但真实Room instrumentation测试依赖尚未发现，必须先建立真实Room事务回滚测试。

## 本批未做
没有修改APP/Worker业务代码、Room Entity/DAO/schema/migration/API/DDL/workflow；没有Room写入、ACK、H3 cleanup、真实D1、Secrets、部署或merge/cherry-pick。

## 下一批
先实现稳定device identity provider与完整只读ownership snapshot（均不写Room业务数据），补并发/映射校验测试；同时等待旧profile backup恢复策略确认，并继续核验H1双端冻结证据。H1未冻结前不得Room apply/H2 ACK。
