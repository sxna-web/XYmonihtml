# APP 动态分组 A+B — DEV-A2 APP 动态同步主链路实施记录

- 批次：第 664 批
- 日期：2026-11-29
- APP 基线：6.00.50 DEV-A1（已上传 GitHub 并核验）
- 本批版本：6.00.50 DEV-A2
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker 分支提交：`f24eafe9b55768cb525569bfa42822fe56d565c5`
- Worker CI：GitHub Actions #270，run `46257505312`，成功，140 项集成测试通过

## 一、DEV-A1 归档核验

用户已将 DEV-A1 两个文件上传到：

`app/versions/6.00.50/DEV-A1/`

- `StarJump-6.00.50-DynamicGroups-AB-DEV-A1-source.zip`
  - 2,414,756 bytes
  - SHA-256：`a34056f93b8f41f56690093cdc874ab11c8144fa8141fb7823e5a6bbd507fb0c`
  - GitHub blob SHA：`12df40ec80be5ab7e9e8ff0f93550380fda25508`
- `StarJump-6.00.50-DynamicGroups-AB-DEV-A1.patch`
  - 42,956 bytes
  - SHA-256：`3fac68ab361b4a02d56bad6ebcc83068159ce150665c25daa6c859748f136184`
  - GitHub blob SHA：`da8af5212b0f55e1756fa25179eece5bc474f65c`

GitHub blob SHA 与本地对应文件的 Git blob SHA 一致，确认上传字节与本地归档一致。原始 6.00.50 ZIP 未被覆盖。

## 二、DEV-A2 APP 实施内容

1. 接入 APP 动态目录 V2：`GET /api/app/groups?schema_version=2`，请求携带本设备所有本地有效卡密 token；服务端按管理员身份返回独立 catalog，并合并设备已有 FREE 授权。
2. 严格快照校验：检查 schema 版本、`snapshot_complete`、管理员作用域、分组 ID、分组模式、卡密/授权关联、每管理员最多一个 FREE 分组、节点 ID/URI，以及每组 `nodes_complete`。不完整或被截断的节点列表会令整个快照无效。
3. Worker 的节点列表使用 2001 条哨兵查询，最多返回 2000 条；若实际超过 2000 条，标记 `nodes_complete=false` 并将 `snapshot_complete=false`，APP 不会误把被截断结果当完整快照。
4. Room v10 新增管理员作用域的远端分组、远端节点、管理员同步代次、待清理墓碑映射表；v9→v10 仅新增表/索引，不清除历史分组、节点、规则或授权。
5. 分组、节点、代次、墓碑在同一个 Room transaction 内原子提交；只有完整快照通过解析且事务成功提交后，才发送 generation ACK。
6. 服务端墓碑按管理员、分组、节点精确隔离；本地快照差异也会创建本地待清理记录。资源恢复时取消本地合成墓碑；服务端墓碑只允许按更高代次恢复。到期后只删除映射表明确拥有的远端记录，手动节点和其他来源不清理。
7. 墓碑清理使用 WorkManager 延迟任务；清理后 ACK 可重试。ACK 服务端采用幂等写入；本地 ACK 只在服务端确认后标记。
8. 新增 `POST /api/app/free-grant`：管理员分享编号解析为管理员身份，按 `device_id + admin_user_id` 一次性领取 FREE 授权；重复领取返回原授权，不重复创建；管理员关闭 FREE 时拒绝；失败尝试使用独立限流桶。APP 在领取成功后立即同步。
9. 卡密激活与 FREE 领取后触发即时同步；MainActivity 前台启动/恢复同步；WorkManager 每 15 分钟周期同步。4xx 授权/客户端错误不做快速重试，等待下一周期或用户重新激活；网络/服务端/不完整快照错误走重试。
10. 后台 `:bg` Worker 提交后通过应用内非导出广播通知主进程，刷新分组、节点和选择状态。
11. 空状态：没有远端分组时显示本地空分组；远端分组出现后隐藏空的本地占位组并优先选择远端组；若占位组中已有手动节点，则继续显示。
12. 手动节点导入不会写入远端管理分组；优先使用本地 ungrouped/普通 BASIC 组。旧五固定槽位、固定 URL、旧刷新入口不恢复；旧 `starJumpBuiltIn` 只保留历史本地保护用途。

## 三、DEV-A2 产物

GitHub 归档目录已创建：

`app/versions/6.00.50/DEV-A2/`

待用户上传：

- `StarJump-6.00.50-DynamicGroups-AB-DEV-A2-source.zip`
  - 2,436,928 bytes
  - SHA-256：`a9ddd6e003005b7a178b90131d2c596ffebab080082518401cbee85cae8cdbff`
- `StarJump-6.00.50-DynamicGroups-AB-DEV-A1-to-DEV-A2.patch`
  - 180,549 bytes
  - SHA-256：`ccb09d7e8e384bb782e5524975f8f21199ecc735075b0d6dd3db2d16c001042b`

源码 ZIP 已通过 `unzip -t`；增量补丁已对 DEV-A1 基线执行 `git apply --check` 和实际应用，并与 DEV-A2 工作树逐文件比对一致。DEV-A2 完整 ZIP 和补丁都未覆盖 DEV-A1。

## 四、测试与验证边界

- DEV-A2 包内 `python -m unittest discover -v`：9 个 unittest 用例通过，另有全部静态/SQLite 脚本断言通过。
- Kotlin 定向桩编译通过：动态目录协议、同步核心、API、Room 实体、WorkManager 调度器和 Worker。
- Worker 候选分支 GitHub Actions #270：140/140 集成测试通过，覆盖多 token、管理员隔离、FREE 领取幂等、关闭 FREE 拒绝、独立限流、节点列表截断、快照完整性、generation/tombstone/ACK 等。
- **未完成**完整 Android Gradle 构建、真实 Room 真机迁移测试、APK 安装/设备测试。
- **未执行**真实 Cloudflare D1 查询/迁移、Worker 部署、生产 secrets/bindings 修改、生产数据写入或 PR 合并。

因此 DEV-A2 仍是内部开发源码包，不得标记为完整生产 A+B、可发布 APK 或已完成线上验收。

## 五、下一步

1. 等待用户将 DEV-A2 ZIP 与补丁上传到上述 GitHub 目录。
2. 上传后核对大小、SHA-256、GitHub blob SHA，登记归档。
3. 再用归档的 DEV-A2 源码跑 Android GitHub Actions 构建；先修复编译错误，再进行真机/Room 迁移验证。
4. Worker 候选分支仍保持独立；未经明确授权不得合并 main、部署 Worker 或执行真实 D1 迁移。


## 2026-11-29｜第665批 Worker V2 过期授权清理与 CI 补充

- 候选 Worker 分支当前 HEAD：`c1869365292da4a2cf8b6b176bd24d58bcf9e1e5`。
- Worker V2 GET 保留设备绑定的过期 entitlement scope 供 24h tombstone 清理；过期 scope 不恢复 CARD 组读取权限；过期 token 仅用于 ACK 已应用 tombstone。
- expiry maintenance 尚未推进管理员目录 generation 时，V2 GET fail closed；设备所有 entitlement token 不完整时拒绝完整快照。
- 修复 V2 SQL template literal 转义，并补 CARD disable-race 测试 fixture。
- CI #275 / run `46260798963` success，head `e030e797894393c7bf9de73866a57775e40cb1d6`；Worker handler 143/143 PASS，workflow 所有步骤 success。当前 HEAD `c186936` 为无文件差异提交，与 #275 的 Git tree、Worker blob 和测试 blob 完全一致。
- #271–#274 的失败均已在修复后由 #275 同树成功结果覆盖；失败原因与修复见第665批会话记录。
- 该 CI 是 GitHub Runner 的 SQLite/mock-D1/Node 测试，不代表真实 Cloudflare D1、Worker runtime、APP 真机或生产验证。
- DEV-A2 ZIP/patch 本体未修改；归档目录 `app/versions/6.00.50/DEV-A2/` 目前只有 README，等待用户上传。两个本地文件大小与 SHA-256 已复核，ZIP integrity PASS。


## 第666批补充｜DEV-A2 清洁归档、严格到期 scope 与 ACK 分批

### APP 端新增修正
- V2 parser 严格验证 Boolean/Integer/Long，不宽松接受字符串和小数代次/时间/端口。
- 增加 `active_admin_user_ids` 与 `expired_entitlements`；过期授权 scope 只用于 24h 本地清理和已应用墓碑 ACK，不恢复过期 CARD 节点读取。
- 以服务端 `purge_at` 为最终清理期限；卡片提前到期/人工禁用的清理期限可以早于 entitlement 原始 expires_at，APP 不再错误要求固定等于 expires_at+86400。
- CARD 分组根据映射中的 entitlement IDs 计算最后一个授权失效的 purge deadline；PUBLIC/ASSIGNED 在管理员没有有效卡密时按该管理员最晚 purge_at 清理。
- ACK 按最多 100 条分批；每批服务端成功后才标记本地 ACK；只提交当前快照管理员范围内的墓碑，避免无权 scope 阻塞其他管理员。
- 同一 generation 的目录内容变化和 generation 回退均拒绝覆盖，保留 last-known-good。

### Worker 候选验证
- Worker V2 GET 保留 device-bound expired/purged entitlement scope；过期 token 不能读取/恢复 CARD 节点，仅用于过期目录清理和 ACK。
- expiry maintenance 未先推进 generation 时返回 `ENTITLEMENT_EXPIRY_PENDING`；token 集不完整时拒绝快照。
- purge_at 以实际生效失效时间为基准；卡片提前到期、人工禁用、卡片失效和卡片行缺失均进入维护清理。
- Worker 分支 `feature/starjump-worker-dynamic-groups-ab` HEAD：`e37707aace95ba7104f4f3896fe5238e03925e25`。
- GitHub Actions #280 / run `46261156761` SUCCESS；Worker handler 144/144 PASS，其他相关测试组及 `node --check` PASS。

### DEV-A2 最终清洁归档
- ZIP：`StarJump-6.00.50-DynamicGroups-AB-DEV-A2-source.zip`，2,432,258 bytes，SHA-256 `5c3decb10525091c634d3fc6a6c677c708e4c7e34f8e1e674ce97cbb78735d13`。
- PATCH：`StarJump-6.00.50-DynamicGroups-AB-DEV-A1-to-DEV-A2.patch`，136,676 bytes，SHA-256 `eb8f95a1919c1815347ae808d207153a5a37800635bd7466f51686801a185868`。
- ZIP integrity PASS；已去除 `__pycache__`/`.pyc`/`.git`/`.gradle`/build 输出。
- 在 DEV-A1 ZIP 上 `git apply --check`、实际 apply PASS；应用后与 DEV-A2 ZIP 逐文件比对一致。
- APP Python 12/12 PASS；五固定槽位、Room migration、后台同步和 UI 静态回归脚本通过。
- GitHub 上传 README 已更新最终大小/SHA：`app/versions/6.00.50/DEV-A2/README.md`；目录仍待用户上传 ZIP/PATCH。

### 未验证边界
- 本轮没有完成完整 Android Gradle/Kotlin 编译、Room 真机迁移、APK 安装或 APP↔Worker 真实端到端测试。此前定向桩编译不代表本轮新增 parser/ACK/expiry 改动已重新编译。
- 没有真实 D1、Worker 部署、Cloudflare secrets/bindings、生产迁移或 PR merge。
- `StarJumpApi.DEFAULT_BASE` 仍是候选 staging 域名，生产 API 域名尚未确认；正式使用前必须确认并配置。
- DEV-A2 是内部开发源码包，不是发布 APK。

### 下一步
1. 用户上传上述两个文件到 `app/versions/6.00.50/DEV-A2/`。
2. 核对大小、SHA-256、GitHub blob SHA 后再跑 Android GitHub Actions 构建。
3. 编译通过后做 Room migration 与真机多管理员/多卡密/FREE/24h 到期/ACK/手动节点隔离测试。
4. 生产 API 域名、真实 D1、Worker 部署和合并需单独授权。
