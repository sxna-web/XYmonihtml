# 第714批会话记录｜ACK/H2函数级依赖闭包与四表DDL静态审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-714
- main核验HEAD：`2c8735f42e400d246ed80147fc10f0bf94d4b1f4`
- 候选分支HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：diverged，candidate ahead 894 / behind 596；merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`；132项文件差异。
- 报告：`docs/audits/StarJump_Worker49第714批ACK_H2函数级依赖闭包与四表DDL静态审计_2026-11-30.md`
- 报告创建commit：`fb2e94f700c9afeb128942cd097a5b3a9179e0af`

## 1. 本批目标

按第713批交接要求，提取ACK/H2事件同步函数依赖，核对main Worker路由插入点，区分ACK处理器与Protocol66 imports的真实依赖；静态审查APP-GROUP-SYNC-002四表DDL和H2/H3风险。仅只读审计，未获业务代码修改授权。

## 2. 实际读取与核验

重新读取main强制项目资料：
- `AGENTS.md`、`README.md`；
- 最新AI接手卡；
- 功能基线、开发进度、工具可靠性总方案；
- Batch77 `D1-HARNESS-ADMISSION-CONTRACT.md`；
- 第713批报告及会话记录。

重新读取候选/main Worker.js及候选migration。候选/main Worker blob分别为：
- candidate：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`
- main：`a4689380215e95c1c9f605fc974cc553b3e7037f`
候选migration blob：`6fd62f714d28aa867a55d98aa3f44a57b13db23e`。

通过反向compare确认候选HEAD为`69e6d87861c065d03075be92b98b7bd32f7e8679`，main基线为`2c8735f42e400d246ed80147fc10f0bf94d4b1f4`。

## 3. 关键发现

- ACK handler直接调用基础输入/响应/授权工具及`readAppCatalogGenerations`；函数体不调用Protocol66 card-group-admin或owner-transfer模块。可以设计为不引入Protocol66四个顶部imports的独立小补丁。
- ACK仍依赖既有entitlements/FREE grants和四张A+B候选表。
- GET V2需`appGroupsForDeviceV2`、`appCatalogV2Response`、generation读取及节点/授权查询；完整CARD分组还探测`app_card_group_mappings`并关联既有card/entitlement/group表。故ACK处理器与Protocol66代码可分离，不等于完整CARD分组数据模型依赖已消失。
- main已有GET `/api/app/groups`，位于顶层设备APP接口区、通用后台session/scope gate之前；候选POST `/api/app/groups/ack`是同级相邻路由。该位置仅为静态插入建议。
- 候选event producers嵌入多个super/user/source/card/entitlement/FREE grant mutation路径；只增加GET V2和ACK不够，必须逐项证明业务mutation与generation event同batch。
- H2 UPSERT使用`excluded.applied_generation >= existing.applied_generation`，同代不同snapshot_hash会覆盖。
- H3 ACK使用`INSERT OR IGNORE`，同device/event不同result_hash冲突被忽略，可能仍返回成功；未实现明确的`ACK_RESULT_HASH_CONFLICT`。
- ACK响应`ack_count`直接返回请求数量，不等于实际新增行数。
- DDL有4表、4索引、12触发器；静态约束总体覆盖generation、复合FK、append-only、tombstone期限和设备applied generation，但result_hash格式未由DDL约束，payload_json允许NULL，bulk多行INSERT依赖json_each/ORDER BY与逐行trigger推进，均未执行运行时验证。

## 4. 测试与环境结果

- 本批执行：GitHub只读文件读取、分支compare、源码函数边界/调用点静态定位、DDL文本审查。
- 未运行Node/SQLite测试；未运行Miniflare/workerd；未执行候选migration。
- 未连接Cloudflare或真实D1；未访问Staging/生产；未读取或修改Secrets/bindings。
- 未修改Worker/APP/DDL/API/test/workflow；未cherry-pick/merge；未部署。
- 候选历史177/177 Actions证据仍仅代表候选分支mock/handler/SQLite测试，不是本批新测试，也不是真实D1并发证据。

## 5. 决策与未完成事项

- 决策：ACK handler可从Protocol66业务模块中解耦；GET V2和CARD映射可见性仍需独立处理；不生成cherry-pick序列，不写业务补丁。
- H2/H3需先完成原子冲突语义设计；APP客户端跨进程result_hash稳定性证据仍不足，不能贸然启用异hash409。
- 事件写路径覆盖仍待逐项审计；不得把候选函数存在视为全覆盖。
- Batch77继续default-deny。Cloudflare production绑定名starjump-staging不能证明隔离；OS级禁网环境不足时不安装/启动Miniflare。

## 6. 回滚与下一批第一优先

本批只新增审计/交接文档，不改业务代码；如需撤销文档，可按Git历史单独回滚本批文档提交，不影响Worker运行。

下一批先逐项映射所有APP可见mutation paths与event同batch覆盖；随后提出H2/H3最小原子SQL修复及回归矩阵，再形成ACK、GET V2、event producers三单元的main最小补丁清单。未经明确授权不得改业务代码、执行D1 SQL、部署或merge。
