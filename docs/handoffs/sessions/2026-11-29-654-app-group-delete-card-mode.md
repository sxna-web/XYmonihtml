# 2026-11-29｜第654批 APP 分组删除保护、CARD 模式接线与 tombstone 回归

- 项目：星跃管理平台 V2.5 / StarJump APP 6.00.50 Dynamic Groups A+B
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 本批目标：继续审计 APP 分组删除与 24 小时清理契约，修复超级管理员删除分组的 CARD 历史保护缺口，并使 Worker APP 分组 CRUD 与 CARD mapping schema 的 `mode='card'` 约束一致。
- 范围：仅候选 Worker49 代码、Node handler integration tests 与项目文档；不触碰真实 D1、Cloudflare 配置或部署。

## 1. 开始前恢复与核对

已重新读取/核对：
- `AGENTS.md`、`README.md`、最新 AI 接手卡；
- V2.5 功能基线、总进度与工具可靠性总方案；
- 第653批独立会话；
- A+B V2 API/生命周期协议、候选 DDL 实施记录、6.00.50 A+B 主设计、DEV1 静态验收记录；
- 当前候选分支 Worker49、CARD mapping candidate schema/trigger、Worker handler integration tests、SQLite tests。

开始时 refs：
- main：`d9f32bd724c651ab9bbe319ea976a827b64f6e20`；
- 候选分支：`9c7be559d4a563ca2f4d1aceb90bad4cb3247709`。

## 2. 只读审计发现

### 2.1 超管分组物理删除保护不一致

- VIP `userAppGroupsRoute` 删除前会读取 `app_card_group_mappings`，只要存在 active 或 removed 历史关系就拒绝物理删除；查询不可用时 503 fail closed。
- 超管 `superAppGroupsRoute` 原先没有相同预检，直接删除 `app_group_sources`、`app_group_members`、`app_groups` 后写 group tombstone。
- 候选 CARD schema 的 `app_card_group_mapping_group_delete_guard` 明确禁止删除任何曾有 mapping 的 group（包含 removed 历史）。超管 route 原先因此可能触发数据库错误，而不是返回稳定业务错误。
- 本批使超管删除与 VIP 删除使用相同 `cardGroupMappingHistory()` 保护；查询不可用返回 503 `APP_GROUP_MAPPING_CHECK_UNAVAILABLE`，有任何历史返回 409 `APP_GROUP_HAS_CARD_MAPPING_HISTORY`。并发预检之后若新 mapping 写入，候选 DB trigger 仍应在物理删除边界拒绝；真实 D1 trigger 未验证。

### 2.2 CARD group mode 白名单不一致

- Worker49 `APP_GROUP_MODES` 原为 `public/assigned/free`，但 CARD mapping candidate schema 的 insert/update trigger 要求目标 group `mode='card'`。
- Worker 用户更新路径已经有 `row.mode === 'card'` 的 active mapping downgrade guard；CARD mapping adapter/read path 也将 card group 单独处理，但 create/update 白名单未允许 card，造成底层 CARD group 无法经标准 APP group CRUD 创建。
- 本批把 `card` 加入允许 mode，并同步超管接口错误提示。
- 现有语义保留：CARD group 存在 active mapping 时不能降级到其他 mode；只有 active mapping 全部撤销后，才允许改为其他可见模式。历史 mapping/history 不删除、不改写。

## 3. 本批实施

修改候选分支文件：
1. `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
   - 超管 group DELETE 增加 CARD mapping/history 预检与 fail-closed 处理。
   - `APP_GROUP_MODES` 增加 `card`；超管 mode 校验提示同步更新。
2. `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
   - VIP group delete：验证 group tombstone 的 resource_type/group_id/payload/delete_after SQL 形状。
   - 验证 group sources、members、group row、目录事件和 audit 同批提交。
   - 验证 group delete 不直接删除共享 `node_records`；节点本地清理由 APP 的远端映射/快照逻辑负责。
   - 新增超管：有 CARD mapping history 时 409 拒绝物理删除；无 history 时 group tombstone 与关联清理同批。
   - 新增 VIP 与超管 CARD group 创建测试。
   - 新增 CARD group 在 active mapping 已撤销后可改为 assigned 的测试，并验证追加 group upsert event。

主要提交：
- 超管删除保护：`aec05ec56411902a973ec5bc8fe7814521e492ec`
- 初版 integration test：`a212fb7c87cc1888d2229238d8a12001bed4a389`
- mock fixture 修正：`07e19f0dbee1aa4507b1145bfa748cc2c44b4aee`
- 多行 SQL 断言修正：`30c044b366a2d3e9efec363972cad9e918567368`
- 断言简化：`018eb96a01b95f85af95cc7c7d81db4c30cb2cf1`
- CARD mode 接线：`3db2d0b62875e597d61830a39e5967f74c7e3758`
- CARD create/transition 测试：`c10f6cb915494958800ca64159f6a8690c956738`

## 4. 分组删除与本地 24 小时清理契约核对

候选 Worker group delete 路径目前执行：
- 删除目标 group 的 `app_group_sources`、`app_group_members` 关系；
- 删除目标 `app_groups` 行；
- 同一 D1 batch 追加 admin-scoped `resource_type='group'`、`event_kind='tombstone'` 事件；
- event payload 包含 `deleted=true`、group name、mode；服务器 CTE clock 生成 `delete_after = created_at + 86400`；
- 同一批写审计。

本批测试直接核对上述 SQL 形状和同批顺序。Worker 不直接删除共享 `node_records`，避免影响其他订阅来源或其他 group。APP 应在完整快照/映射表确认后，按 tombstone deadline 清理本地 StarJump Remote group 与其明确映射的 nodes；手动节点、普通本地组、其他订阅来源不受影响。

协议限制仍然成立：设备在 deadline 前完全离线且未收到 tombstone 时，服务器无法远程清理；恢复联网后必须补拉未 ACK tombstone，若 deadline 已过立即清理。

### 类型变更边界

- 本批验证的是 APP catalog 的 CARD mode 与 public/assigned 等受众模式切换，不等同于后台其他“APP 对接分享/星链接/普通链接”业务类型之间的全部转换路由。
- CARD group 从 `card` 改为其他 mode 时，active mapping 必须先撤销；保留历史 mapping 后允许改型，Worker 追加 group upsert event。APP 端必须依赖完整 snapshot 的 per-device diff 识别本设备不再可见的远端映射，并以 server_time + 86400 作为本地 cleanup deadline。
- APP 端 snapshot diff/Room transaction/WorkManager 仍未实现，因此不能宣称本地节点已实际清理。其他分享类别转换路由仍需单独审计。

## 5. CI 与失败排障

最终候选分支 HEAD：`c10f6cb915494958800ca64159f6a8690c956738`。

最终 GitHub Actions：
- Run：`46234564286`
- 结论：**SUCCESS**
- Worker integration：131/131；
- SQLite schema：8/8；
- Worker bulk catalog SQL：7/7；
- CARD mapping/admin SQLite：28/28；
- CARD SQL plan：12/12；
- CARD D1 adapter：21/21；
- CARD service/handler：28/28；
- Worker `node --check`：PASS；
- 合计：**235 项**自动化测试通过。

失败尝试完整保留：
- Run `46234267356`（初版 test commit）：3 个新断言失败。原因：group delete mock 没有返回超管查询所需的 `SELECT * FROM app_groups WHERE id=?`；另一个多行 SQL regex 断言写法不正确。
- Run `46234369095`：只剩 1 个多行 SQL regex 断言问题；超管历史保护/删除两个测试已通过。
- Run `46234381519`：修正 regex 后 128/128 Worker integration PASS，232 项总测试 PASS。
- Run `46234420850`：将多行 regex 改为稳定的 SQL substring assertions，232 项 PASS。
- Run `46234540550`：CARD mode 业务代码提交，232 项 PASS。
- Run `46234564286`：最终新增 3 个 CARD group tests，131/131 Worker integration PASS，235 项总测试 PASS。
- 以上均为 GitHub runner SQLite/Node/mock-D1/静态 SQL 形状测试，不等于真实 Cloudflare D1 或 Worker runtime。

## 6. 当前状态与未完成项

- 候选分支 HEAD：`c10f6cb915494958800ca64159f6a8690c956738`。
- Worker49 现有 group delete / CARD mode 逻辑已按上述候选实现和 CI 验证。
- APP DEV1 源码 ZIP 本体仍未上传到仓库；用户已明确手上没有。仓库中的原始 6.00.50 baseline ZIP 不等同 DEV1 patch ZIP。
- APP V2 parser、Room 原子 snapshot、last-known-good、per-device snapshot diff、WorkManager 24h cleanup、ACK-after-commit、Room instrumentation、真机验证仍未完成。
- 其他分享业务类型之间的 APP integration group 转换路由尚未审计完毕。
- 超级管理员卡密 owner-transfer 原子 service/API 仍未实现。
- V2 DDL 未执行真实 D1；Worker 未部署；未进行 Staging/生产；未合并 PR；未修改 Secrets/bindings；未构建/签名 APK。

## 7. 回滚与下一批

- 本批只改候选分支 Worker49 和 Node integration tests；未改数据库/APP ZIP/生产配置。
- 回滚方式：在候选分支按提交逆序 revert 本批 Worker49 与对应测试提交；不得在 main 或生产直接回滚/部署。
- 下一批优先审计并设计超级管理员 CARD owner-transfer 原子 service/API：同一原子批次内软撤销旧 owner active mappings、逐关系追加 append-only history、catalog generation/events、idempotency 和 audit，再变更 owner；保留旧 owner 历史，不能把旧关系改写到新 owner。先覆盖失败回滚、重复 request、并发 mapping、跨管理员隔离测试，再实施最小候选代码。
- 同时继续保留 APP 客户端闭环为明确未完成项；不因 Worker CI 成功而标记 APP 24h 本地清理已完成。
