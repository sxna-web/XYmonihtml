# 第751批会话｜H1/H2/H3字段白名单评审与协议内部一致性审计

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-751
对应报告：docs/audits/StarJump_APP_DEV-A2第751批H1H2H3字段白名单评审与协议内部一致性审计_2026-11-30.md

## 目标
逐项评审H1/H2/H3候选字段、数字/null/Unicode/排序规则，核对H2语义与hash-vector schema是否一致，并审查H3 already_absent是否违反精确映射所有权安全边界。

## 实际发现
- H1候选字段覆盖admin/generation、group权限属性、CARD/FREE来源ID和node连接属性；推荐集合按稳定ID排序、UI顺序独立。
- P1 parser只检查Long范围，未检查JS safe integer；2^53+1仍可通过。
- H2协议正文定义为复用H1 snapshot_hash的applied receipt、不生成第二个SHA；但vector schema把H2列为hash_kind，verified时要求expected canonical bytes和expected SHA，形成内部矛盾。
- 推荐H2默认作为receipt行为向量，不独立生成H2 digest；若选择独立digest，需新增API/DB字段/Worker契约。
- H3 already_absent若仅因mapping缺失而新生成成功ACK，可能违反用户已确认的“无精确mapping不推断远端所有权”规则；推荐首次处理mapping缺失时blocked_by_mapping_conflict。
- 13个pending向量保持不变，不生成golden bytes/hash。

## 结论
H1/H2/H3继续BLOCKED / NOT FROZEN。等待H2是否独立digest、H3 mapping缺失是否fail closed两项产品语义确认。

## 测试与边界
只做协议/源码静态审查；未生成hash/bytes、未运行APP/Worker/Room/D1测试；未修改业务代码或向量文件；未连接真实D1、未执行SQL/DDL/DML、未读Secrets、未部署/merge/cherry-pick。

## 下一批
第752批依据用户确认修订协议和vector schema；未确认则保持pending，不实施业务代码。
