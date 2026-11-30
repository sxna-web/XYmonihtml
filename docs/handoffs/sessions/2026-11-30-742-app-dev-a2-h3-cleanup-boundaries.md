# 第742批会话｜DEV-A2 H3墓碑清理本地对象边界复核

日期：2026-11-30  
对应报告：`docs/audits/StarJump_APP_DEV-A2第742批H3墓碑清理本地对象所有权与保留边界审计_2026-11-30.md`

## 实际操作
- 继续使用第740批已校验P1源码ZIP，不要求用户下载或重新上传。
- 读取ProxyGroup、ProxyEntity、GroupManager、StarJumpDynamicCatalogEntity、ChainBean和Room schema v10。
- 搜索starJumpRemote所有源码引用，确认当前没有H3 cleanup或group demote业务实现。
- 核对remote group/node mapping主键、唯一索引、外键级联关系。
- 核对GroupManager对reserved group的clear/delete保护，以及普通deleteGroup无差别删除group内ProxyEntity的行为。
- 核对ChainBean以BLOB保存ProxyEntity ID列表，没有数据库外键。

## 结论
- remote node map是当前唯一能证明某个ProxyEntity归属某个远端node的映射；没有映射的本地节点不得按名称/URI推断删除。
- ChainBean可能引用远端映射ProxyEntity；删除前必须保护链式配置引用。
- 组内混有本地节点或chain引用时，不能调用通用GroupManager.deleteGroup。
- 是否将远端组demote为普通本地组、节点如何脱离远端组保留，尚无已确认规则；H3不得ACK不确定结果。
- 第741批H3三个outcome不足以表达本地保留情形；H3仍BLOCKED / NOT FROZEN。

## 测试边界
仅源码静态读取与搜索；未运行Android/Room/Worker测试、JCS或golden vectors；未连接D1、未执行SQL/DDL、未读Secrets、未部署/merge/cherry-pick。

## 下一批
第743批：明确H3本地保留/转本地规则及outcome，设计chain引用扫描和Room事务边界；补H1 safe integer负向样例。未确认前不改业务代码。
