# AI-B 会话记录｜2026-12-01 22:21–｜产品规则拍板记录 + 分组命名/H2 升级策略落地

> 类型：AI-B（DEV-A2 客户端）规则确认与实施
> 分支：`ai/room-apply`；父提交 `6aec531`
> 本批提交：见下方「提交」
> 需求依据：用户 2026-12-01 22:21–22:40 的口头拍板 + 指导书 3.5.x/9.2/9.3/9.6
> 归档目标：让后续 AI 一眼看懂“已确认规则 + 代码落点 + 未完成项”

---

## 1. 本轮拍板结果（用户明确回答）

| # | 问题 | 用户选择 |
|---|---|---|
| 4 | 分组命名 | **B：APP 本地生成**；普通组`星跃N`（**每个管理员各自从 1**）、免费组`星跃免费`；**多管理员**时后缀`·VIP管理员id后两位`；免费组名不是“星跃免费分组” |
| 5 | 手选节点 | **A**：手选节点**一直排第一直到改选**；测速期间保持可用；真正最低延迟排第二；列表刷新**自动滚到置顶项**；被选中/连接中/测速中/连接成功后自动测试/连接失败都要有**彩色圆点+文字**标识（防呆） |
| 1 | H2 回执 | 按推荐 **B**：同代 + 不同 canonicalization version + 无 ACK 证据 → 允许覆盖；同代同版本异 hash / 代次回退仍 fail closed |
| 2 | 备份恢复 | 按推荐 **B**：同步入口自愈（有回执/墓碑但无映射 → 清本设备同步元数据 + 全量同步），不改备份 UI |
| 3 | FREE 领取 | 按推荐 **A**：激活页「绑定管理员」弹窗内新增「领取免费分组」；成功后即时同步 |
| 6 | ACK 发送器 | 按推荐 **A**：等 H1/H2/H3 冻结后再实现 |

规则全文与代码落点：`docs/app/versions/6.00.50/APP_动态分组A+B_已确认产品规则与后续AI实施指引_2026-12-01.md`。

## 2. 本批实施

### 2.1 分组命名（4B）

- 新增 `starjump/StarJumpGroupNaming.kt`：`星跃N`（每管理员从 1，只计普通组）、`星跃免费`、
  多管理员后缀 `·{adminUserId.takeLast(2)}`。
- `StarJumpCatalogApplier`：按快照顺序计算显示名，写入本地 `ProxyGroup.name` 与映射表 `name`；
  远端改名不再影响显示名（显示名由序号决定），序号变化会触发本地重命名。
- 测试：`StarJumpGroupNamingTest`（5 项）+ applier 新增「免费组不占序号」用例；原 applier 断言同步更新。

### 2.2 节点排序与状态（5，纯逻辑）

- 新增 `starjump/StarJumpNodeRanking.kt`：
  - `order(nodes, selectedId)`：手选节点置顶（不存在则回退纯延迟序）、其余按延迟升序、未测速最后、同延迟按 id。
  - `status(...)`：`连接失败 > 连接中 > 已连接·测速中 > 测速中 > 已选中 > 无`。
  - `StarJumpNodeStatus` 带确认的中文文案。
- 测试：`StarJumpNodeRankingTest`（7 项）。
- **UI 渲染未落地**：置顶排序、彩色圆点+文字、自动滚动需要 overlay `ConfigurationFragment`（1723 行）
  与 `layout_profile.xml`；本批只提供已测试的纯规则，下一批做 UI。

### 2.3 H2 版本升级白名单（1B）

- `StarJumpH2ReceiptWriter` 增加 `preFreezeVersionUpgrade`（默认 true）；`Targeting` 记录是否允许升级。
- `StarJumpH2ReceiptStore.persist(row, allowVersionUpgrade)`：Room 适配在允许时用 `updateAdminSyncState`
  显式覆盖同代回执；其余路径仍走严格 `persistAppliedGenerationReceipt`。
- 测试：新增「冻结前允许版本升级」「冻结后拒绝」两项；原有「同代同版本异 hash 拒绝」保持通过。

## 3. 测试证据

- 本机桩编译 + JUnit4：**OK (74 tests)**（命名 5 + 节点 7 + H2 2 新增，其余为既有批次）。
- CI `DEV-A2 JVM Gate`：见第 5 节。

## 4. 未完成 / 下一批

1. 节点列表 UI overlay：置顶排序、彩色圆点+文字、自动滚到置顶项、连接失败状态（真机验证）。
2. 备份恢复自愈（规则 B）：DAO 按设备清理 + 同步入口检测 + 单测。
3. FREE 领取：`StarJumpApi.freeGrant` + 激活弹窗按钮 + 成功后即时同步。
4. ACK 发送器：等冻结。
5. Room instrumentation / 真机 E2E。

## 5. CI 结果

- `ci-status-jvm` / `status/dev-a2-jvm-latest.txt`：**`6ae1434` → `jvm_tests=success`**（`2026-12-01T14:47:07Z`）。
  真实 KSP/Room 编译 + `testOssDebugUnitTest` + release Kotlin 编译通过。
- 本机桩编译 + JUnit4：**OK (74 tests)**。
- 仍不是 Room instrumentation、真机或生产验证。

## 6. 回滚

- 命名：`git revert` 对应提交后，本地组名在下一次同步时按服务端名恢复（applier 会重命名）。
- H2 升级策略：把 `preFreezeVersionUpgrade` 置 false 即回到严格模式，无需回滚数据。
- 纯逻辑文件删除不影响既有数据。
