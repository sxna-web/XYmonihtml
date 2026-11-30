# APP Groups V2｜H1/H3 双端固定哈希向量目录规范

状态：规范模板；摘要算法、字段与版本尚未冻结。此目录只容纳真正生成SHA-256的H1/H3向量，不包含猜测的golden hash。

## 目录约定

- vector.schema.json：仅H1/H3哈希向量schema。
- pending/H1-*.json：H1目录内容哈希候选。
- pending/H3-*.json：H3墓碑事件终态结果哈希候选。
- H2不属于哈希向量，见同级 receipt-vectors/README.md。
- APP与Worker必须读取同一语义输入fixture，各自独立执行canonicalizer；先逐字节比较canonical bytes，再比较SHA。
- 只有双端真实源码与测试证据齐全，才可将fixture标记为verified。

## H1/H3哈希向量字段

- vector_id：稳定唯一编号，仅H1或H3前缀。
- hash_kind：仅H1或H3。
- status：pending_cross_implementation或verified。
- canonicalization_version：未冻结时为null。
- input：原始语义输入，保留JSON类型。
- expected_canonical_bytes_hex / expected_sha256：仅双端验证后填写。
- evidence：verified必须同时具备APP与Worker独立commit/source/test证据。

## 覆盖范围

### H1
目录重复计算、集合输入顺序变化、null/缺字段/空字符串、Unicode、数字安全边界、URI原样保留、排除字段变化、当前管理员可见字段变化。

### H3
精确删除、较高generation覆盖、相同event的终态重放、事件身份隔离、事务失败/进程重启。阻塞情况属于rejection/behavior tests，不得生成成功H3 hash。

## H3退役候选

原 pending/H3-02.json 与 pending/H3-05.json 使用already_absent作为新成功outcome，违反第752批确立的精确映射fail-closed规则，已退役并迁入rejection-cases.md，不再作为哈希向量。

## 验证门槛

- H1/H3分别定义domain separation、字段白名单、排序键、UTF-8/Unicode、null/缺失、数字、URI与字节编码。
- 双端分别输出canonical bytes；先比字节，再比SHA-256。
- 缺源码路径、commit或测试证据时不得verified。
- mock、文档样例、SQLite-only或手工hash不能替代真实APP↔Worker互操作。

## 第773批｜H1-01..05双端Golden验证（2026-12-01）

- H1-01..05均已完成APP与Worker独立canonicalizer的canonical bytes逐字节比较，再比较SHA-256；全部状态更新为`verified`，每项记录双端commit/source/test证据。
- H1-01：457 bytes；SHA-256 `9b84b179f52e3f9f9935a64a3a798406787d5f8ba855cd82a3863c939736216f`。
- H1-02：616 bytes；SHA-256 `048ac3abaac20ac72dc4445ec3262c3b27fe633c3b0b5ed1b693af0ef85b49ba`。
- H1-03：488 bytes；SHA-256 `560bb5d3116e9e461d3b257a000fd3e9a6957b3e5cacdd959b50723d5fe39eef`。
- H1-04：457 bytes；SHA-256 `e2128df7b42daf1b43daf00cd916de17f0d48cc8ceea46e623a3b3ba334c869a`。
- H1-05：464 bytes；SHA-256 `8d3d429a4ce1157a2f343a9a8d37a6d242bc20baa2869af9c4f45729d820130f`。
- APP Run #136 `46469036930`、Worker Run #75 `46469026607`、官方Schema/fixture Run #57 `46470051344`均SUCCESS。
- H1-01..07全部verified不等于H1整体冻结；业务调用链、Room事务、H2 receipt/outbox、ACK、H3 cleanup及生产环境验证仍未完成。

## 安全边界

不存放真实授权token、卡密、订阅URL、私钥或生产用户数据。fixture仅使用合成输入。


## 第769批｜H1与当前Worker/APP响应语义对齐（2026-11-30）

- H1-05新增FREE组候选：mode=free、locked=true、free=true、card_ids/entitlement_ids为空；仍为pending，不填写canonical bytes/hash。
- H1-01..04已将VLESS URI、host/port和fragment节点名调整为可由Worker49当前parseNodeUri生成的输入；H1-03保留NFD Unicode与原始percent-encoded URI覆盖。
- hash schema现在与APP parser对齐：mode包含public/card/assigned/free；locked必须true；free与mode交叉约束；port为1..65535/null；node.name为string/null；node.uri必须为非空无空白字符串；admin/event/device ID格式收紧。
- 官方Draft 2020-12验证入口同步扩展为8项H1/H3 + 7项H2及11项负向变异检查。所有H1/H3/H2仍为pending_cross_implementation；本批不冻结H1、不生成golden SHA。


## 第769批官方验证结果

- Actions Run #15（46449965754）通过：Draft 2020-12 meta-schema 2/2；H1/H3 8项 + H2 7项，共15项fixture；schema负向变异11/11；H1跨字段/语义负向检查4/4。
- 所有fixture仍为pending_cross_implementation；通过schema与静态语义检查不代表APP/Worker canonicalizer或JCS/SHA互操作已实现。


## 第772批｜H1数组排列不变性成对向量（2026-11-30）

- 新增H1-06（排序基准）与H1-07（完全相同语义数据，仅groups、nodes、card_ids、entitlement_ids数组顺序反转）。
- 两个fixture均保持`pending_cross_implementation`与`canonicalization_version=null`；预期canonical bytes应相同，但在APP/Worker独立canonicalizer完成前不填写expected bytes/SHA。
- 官方Schema validator fixture总数从8项H1/H3调整为10项H1/H3（7项H1 + 3项H3），H2仍7项。


### H1-06/H1-07 双端验证结果

- 状态：`verified`（仅这两个vector；H1整体仍NOT FROZEN）。
- APP Run #112 `46458920500`：H1 canonicalizer 7项JUnit全部通过；两份vector输出的canonical bytes各1860个hex字符（930 bytes）。
- Worker Run #49 `46458202100`：H1 canonicalizer 10项Node tests全部通过。
- 两端H1-06与H1-07 canonical bytes hex逐字节完全相同，且SHA-256一致：`832bc9d048c84b04dc95d424c188729bb52d2fbb778d9b9d72cf35b302946290`。
- 已在H1-06/H1-07写入相同expected_canonical_bytes_hex/expected_sha256，canonicalization_version=`h1-jcs-v1`，并记录APP/Worker commit、source path、test path、test name、verified_at。
- 官方schema/fixture validator仍需在本轮verified fixture更新后再跑一次；APP/Worker候选CI也需在新增golden assertions后再次通过，方可结束第772批。
