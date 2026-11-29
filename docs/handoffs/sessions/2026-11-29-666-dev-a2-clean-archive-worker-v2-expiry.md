# 第666批会话记录｜DEV-A2 清洁归档、过期 scope 与 ACK 完整性

日期：2026-11-29
仓库：sxna-web/XYmonihtml
APP 基线：6.00.50 DEV-A1
APP 工作版本：6.00.50 DEV-A2
Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`

## 1. 恢复检查

- 已先读取根目录 AGENTS.md、README、最新 AI 接手卡、开发进度记录、第663批会话记录，以及 DEV-A1/DEV-A2 实施报告与第665批会话记录。
- 发现此前接续记录已建立 DEV-A2 上传目录 `app/versions/6.00.50/DEV-A2/`，其中已有 README；本批没有重复建目录。
- DEV-A1 原始归档仍保持不变；DEV-A2 从 DEV-A1 独立派生。
- 本地 DEV-A2 工作树存在并继续使用；没有将其误判为已上传 GitHub。

## 2. DEV-A2 APP 代码修正

- V2 解析器改为严格验证布尔/整数类型，不接受把字符串或小数宽松转换成代次、端口和时间戳。
- 增加 `active_admin_user_ids` 与 `expired_entitlements` 解析；检查过期授权的管理员作用域、唯一 entitlement ID、状态和服务端 purge_at。
- 服务端 purge_at 是最终清理期限；卡片提前到期/管理员提前禁用时，清理期限可早于 entitlement 原始 expires_at，因此 APP 不再错误强制 purge_at 必须等于 expires_at+86400。
- 远端组/节点快照差异按服务端 purge_at 安排清理；CARD 组根据其上次映射的 entitlement IDs 计算最后一个授权失效的清理期限；PUBLIC/ASSIGNED 组在管理员全部卡密失效时按该管理员最晚 purge_at 清理。
- ACK 按 Worker 100 条上限分批；每批成功后再标记本地 ACK；只发送当前快照管理员作用域内的 ACK，避免过期/无权管理员事件阻塞其他管理员。
- 同一管理员 generation 内容不同则拒绝覆盖，代次回退拒绝，保持 last-known-good。
- 未修改原始 ZIP 或 DEV-A1。

## 3. Worker 候选修正与 CI

- V2 GET 使用设备绑定 token 验证过期/已 purge entitlement scope；这类 token 仅可取得空/剩余目录、服务端清理期限和完成既有墓碑 ACK，不恢复 CARD 节点读取。
- 当 expiry maintenance 尚未推进 generation 时返回 `ENTITLEMENT_EXPIRY_PENDING`，不发布混合代次目录。
- 设备授权 token 集不完整时拒绝权威快照。
- expiry maintenance 将 purge_at 锚定到实际生效失效点：entitlement 自身到期、卡片更早到期、人工禁用/卡片失效分别处理；缺失卡片行也会进入维护清理。
- 过期授权 ACK 仍按 device_id + entitlement HMAC 绑定验证；只允许确认已应用事件。
- 候选分支 HEAD：`e37707aace95ba7104f4f3896fe5238e03925e25`。
- GitHub Actions #280 / run `46261156761` 成功；Worker handler 集成测试 144/144 PASS，schema/Protocol66/owner-transfer 相关测试组及 Worker `node --check` 通过。
- #271–#279 的历史失败仍保留；#280 为修复后通过结果，不删除历史记录。

## 4. DEV-A2 清洁归档

- 最终源码 ZIP：`StarJump-6.00.50-DynamicGroups-AB-DEV-A2-source.zip`
  - 2,432,258 bytes
  - SHA-256：`5c3decb10525091c634d3fc6a6c677c708e4c7e34f8e1e674ce97cbb78735d13`
- DEV-A1→DEV-A2 补丁：`StarJump-6.00.50-DynamicGroups-AB-DEV-A1-to-DEV-A2.patch`
  - 136,676 bytes
  - SHA-256：`eb8f95a1919c1815347ae808d207153a5a37800635bd7466f51686801a185868`
- ZIP `unzip -t` PASS；压缩包已排除 `__pycache__`、`.pyc`、`.git`、`.gradle` 和 build 输出。
- 使用 DEV-A1 ZIP 重新执行 `git apply --check` 与实际 `git apply`，PASS；应用后的源码树与 DEV-A2 完整 ZIP 逐文件比较一致。
- `test_starjump_dynamic_catalog_v10.py`：12/12 PASS。
- `test_five_starjump_slots.py`、`test_650_entitlement_room_migration.py`、`test_647_startup_group_background.py`、`test_starjump_646_ui_requirements.py`：直接运行均 PASS。
- GitHub README 已更新到最终文件名、大小和 SHA：`app/versions/6.00.50/DEV-A2/README.md`，更新提交 `d0cb82d73e95cf2b6705470936fcabb8ce12fce6`。
- ZIP/patch 二进制尚未上传 GitHub；目录当前只有 README，等待用户自行上传。

## 5. 验证边界

- 本轮没有成功执行完整 Android Gradle/Kotlin 编译：当前容器没有 Android SDK，Gradle Wrapper 分发环境不可用。此前第664批记录的 Kotlin 定向桩编译不等于本轮新修改已编译。
- 没有 Room 真机迁移、APK 安装/设备验收、真实 APP↔Worker 端到端测试。
- Worker CI 使用候选代码、mock D1/SQLite/Node 环境；没有对真实 Cloudflare D1 执行迁移。
- 没有 Worker 部署、Cloudflare secrets/bindings 修改、Staging/生产变更、PR merge。
- APP 的 `StarJumpApi.DEFAULT_BASE` 仍为候选 staging 域名；尚未确认生产 API 域名，正式使用前必须确认并配置。

## 6. 下一步

1. 用户将两个最终文件上传到 `app/versions/6.00.50/DEV-A2/`，保留文件名。
2. 上传后核对文件大小、SHA-256、GitHub blob SHA；不匹配则停止构建。
3. 用归档 ZIP 运行 Android GitHub Actions 构建，按真实日志修复编译错误。
4. 编译通过后再做 Room migration、空分组/多管理员/多卡密/FREE/到期 24h/ACK 重试/手动节点保护真机测试。
5. 生产 API 域名、真实 D1、Worker 部署、Secrets/bindings、PR merge 均需另行确认，不自动执行。

## 7. 回滚

- DEV-A2 ZIP 和 patch 均独立于 DEV-A1；不覆盖 DEV-A1 和原始 6.00.50。
- Worker 候选分支保留第280次 CI 通过 HEAD；若后续出现问题，只在候选分支回滚，不触碰 main/生产。
