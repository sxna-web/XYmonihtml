# 会话归档｜StarJump APP 动态分组 A+B 方案纠正与连续性恢复

- 日期：2026-11-29
- 批次：6.00.50-DYNAMIC-GROUPS-AB-BASELINE-RECOVERY
- 仓库：sxna-web/XYmonihtml
- 分支：main（只读核对；本归档文件创建后才产生文档提交）
- 本记录性质：真实会话历史与交接记录；不代表源码实现或部署。

## 1. 用户本轮要求
- “上面的 AB 结合，继续”。
- “继续，做好历史记录与读取记录，一定不要用错方案。”
- 明确纠正：不要再使用原来的五个固定槽位，不要沿用旧静态订阅方式；历史本地数据不覆盖、不擅自删除。

## 2. 开始工作前的读取记录（GitHub main）
已实际读取：
- `AGENTS.md`，blob SHA `52c0ef7f432d587c156083f325647abadc666f39`。
- `README.md`，blob SHA `5f44ae8abb27bc9539e1cd53d1ee4aaffc984cc5`。
- `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`，blob SHA `5caa62fb79a3e31e4483b382340eb6308a3d325b`。
- `docs/星跃管理平台V2.5_功能基线与权限验收规范.md`，blob SHA `dc8f6fcc0f3e2f8ac18ccdb638e34ace1fd1386e`。
- `docs/app/versions/6.00.50/APP_版本基线锁定与DEV交付报告_2026-11-29.md`，blob SHA `22028bd1c3db31666c0142801d3b27010bbb4a11`。
- 工具可靠性方案已读取；文件末尾/关键约束已检查（该次工具输出对超长文件做了截断，不能声称逐字完整读取）。
- 开发进度文件已读取部分内容；超长记录输出被截断，不能声称已逐行读取全部历史。

## 3. 分支/PR 核查
- GitHub 搜索没有找到名称或内容匹配“DynamicGroups AB DEV1”的分支。
- GitHub main 代码搜索没有找到“StarJump dynamic group generation tombstone ACK”等动态 A+B DEV1 实施记录。
- 当前开放 PR 检索返回 PR #2 与 PR #1；PR #2 标题为 V2.5.0 RC1 候选，状态 Draft/Open/Unmerged。PR #2 最新检索摘要 head 为 `cc81ab03af9fb53af985a14a7e93521880cbb76f`；其 body 标记仍是候选、未批准生产。
- PR #2 明确指出多卡密分组、24h tombstone/cleanup ACK 未完成；不可将其视为 A+B 已实现。
- 因此上一轮助手回复中 DEV1 ZIP、18/18 测试和 Worker lifecycle CI 的说法未能从当前 GitHub 证实，本批不把这些作为已完成事实，不提供未核验 sandbox 下载链接。

## 4. 读取后的关键设计纠正
- A+B 必须是一套共享 identity/generation/tombstone/ACK 契约。
- 五固定槽、固定 Paste.gg URL、旧式静态槽位刷新、按 displayName 匹配更新/删除全部从新动态分组方案排除。
- 历史本地分组/节点/规则保留，不自动认领为远端动态组；只允许删除映射表明确归属 StarJump 远端托管且 scope/ID 完全匹配的对象。
- 新动态组按管理员 scope + 服务端 group ID 稳定映射；卡密分组按管理员 + card ID + server group ID 区分；FREE 组按同一管理员稳定去重。
- 每个 device + admin scope 单调 generation；分组删除/改型写 tombstone；APP 在本地事务成功后 ACK；24 小时截止时间与离线补清理都需服务端可追溯。
- 同步必须原子提交并保护 last-known-good、手动节点和其他来源订阅。

## 5. 本批实际操作
- 读取 GitHub 当前 main 文档与 PR 搜索结果。
- 搜索当前仓库默认分支及候选分支相关动态分组实施痕迹；未发现 A+B DEV1 交付证据。
- 建立 A+B 联合设计基线文档（本会话提交后 read-back 核验 SHA 另记）。
- 建立本会话独立历史记录和下一会话读取补充。
- 本批没有修改 APP Kotlin/Java/Gradle 源码，没有修改 Worker/HTML，没有执行 D1 DDL/DML，没有部署、没有合并 PR。
- 本批没有运行 Python/SQLite/Android/Worker 测试；测试状态为 NOT RUN。

## 6. 数据/API/安全影响
- 当前只新增文档，不改变 Room schema、D1 schema、Worker 路由、APP 行为或线上数据。
- 未来 Room/D1 schema 必须先对照真实现有表结构和迁移路径设计；Room version、表名和 SQL 目前均未批准。
- 任何 Staging/生产 DDL、Worker 部署、Secrets/bindings 修改和 PR 合并仍需用户明确批准。
- 新协议未完整上线前，APP 动态同步必须 fail-closed，不允许回退到五槽静态订阅。

## 7. 测试与证据
- GitHub 文档读取：完成，SHA 见第2节。
- GitHub 分支搜索：完成，未找到 dynamic groups A+B DEV1 分支。
- GitHub PR 搜索：完成，PR #2 Draft/Open/Unmerged。
- GitHub code search：未发现 DEV1 记录。
- APP Gradle 编译：未执行。
- Android 真机/Room instrumentation：未执行。
- Worker handler 测试：未执行。
- SQLite/D1/Staging/生产测试：未执行。
- 生产部署：未执行。

## 8. 风险、未完成与回滚
- 6.00.50 源码实际目录/ZIP仍需在本批后续源码阶段重新解包并逐项检查；本批未修改源码。
- PR #2 当前候选 Worker 的 groups API 与 generation/tombstone/ACK 尚需对照真实分支源码，不可只凭 PR 描述。
- 设计中的 ACK 路由、D1 表结构、generation 事务落点、tombstone retention 尚需代码级审查。
- 回滚：本批仅新增文档；若设计文档后续被否决，可通过单独 revert 本批文档提交回滚，不涉及数据回滚。
- 下一批唯一优先任务：取得并校验锁定的 6.00.50 ZIP 工作副本，同时只读检查 PR #2 Worker49 当前 groups/links handler、数据库写入路径和现有测试；据此冻结 A+B API/schema 契约，再开始独立 DEV 实现。

## 9. 最新读取入口
- 联合设计：`docs/app/versions/6.00.50/StarJump_APP_6.00.50_DynamicGroups_AB_联合实施基线_2026-11-29.md`
- 本会话记录：`docs/handoffs/sessions/2026-11-29-650-dynamic-groups-ab-baseline-recovery.md`
- 下一会话读取补充：`docs/handoffs/StarJump_V2.5_接手补充_6.00.50动态分组AB_2026-11-29.md`
- 当前 GitHub branch / PR 状态仍以读取时结果为准；下次开始必须重新检查最新 SHA。


## 10. 读取纠正补记（2026-11-29，发生于本会话稍后）

首次按宽泛关键词搜索分支/代码时没有结果；随后读取总进度文件完整尾段，发现已有先前 A+B 设计、DEV1 补丁报告和 Worker B 候选 DDL 报告。再按精确路径读取并核验：

- 既有联合设计：`docs/app/versions/6.00.50/APP_动态分组与服务端生命周期A+B联合实施设计_V1_2026-11-29.md`，blob SHA `ceaa941287906d663757df3d2878c01720edc1d4`。
- APP DEV1 报告：`docs/app/versions/6.00.50/APP_动态分组A+B_DEV1_源码补丁与静态验收记录_2026-11-29.md`，blob SHA `ea40937c0682a52cf68b5419cc52defef48f6deb`。记录本地 ZIP SHA-256 `e486a034ff8b618302b361d81595249e61b4cdd662a8a500d1626afbad81d32c`、2,389,676 bytes；仍未上传 GitHub。本次未取得 ZIP 字节，未独立重跑其 18/18 Python tests。
- Worker B DDL 报告：`docs/backend/StarJump_V2.5_APP动态分组生命周期同步表DDL候选与SQLite验收记录_2026-11-29.md`，blob SHA `3e7bc2fe791ef6305f2eb46b08a234f1339a5229`。
- 候选分支 `feature/starjump-worker-dynamic-groups-ab` 存在。已读取 SQL blob `5d3e810e6710d5a29999b04919782c3cc329286c`、测试 blob `b2298df569bb98fc499684e39b2434c0cb013c53`、workflow blob `e0a701fff2248d65a8707a8571fad445a24cdd55`。Worker49 文件在该分支可读取，blob `a5710637ec03e9a40045de50d825b7f87f4dceb5`，但本次尚未核对它与候选分支 HEAD 的完整关系。
- CI Run `46213859240` 的 job `141193335550`（local-sqlite-only）success。

更正：本会话第3节“未发现 A+B DEV1 交付证据”只代表首次宽泛搜索结果，不代表仓库没有这些记录；以本节精确路径读取结果为准。APP DEV1 有基础补丁记录，Worker B 有候选 DDL + SQLite-only CI；完整 APP 同步和 Worker generation/tombstone/ACK handler 仍未完成。此前创建的补充设计不能替代早先主设计，也不能作为已实现证据。


## 11. Worker B 候选 DDL 静态复核补记

- 新读取并检查候选 SQL `APP-GROUP-SYNC-001.sql`（blob `5d3e810e6710d5a29999b04919782c3cc329286c`）、SQLite 测试（blob `b2298df569bb98fc499684e39b2434c0cb013c53`）和 workflow（blob `e0a701fff2248d65a8707a8571fad445a24cdd55`）。
- DDL 的 generation 与 acked_generation 位于 device/admin 同一行；而 A+B 主设计需要管理员级 catalog generation 与设备级 applied/ACK 状态分离。设备级 tombstone fan-out、从未登记/删除后新设备、逐事件 ACK、24h deadline 强制语义、资源再次删除历史保留也未由当前 DDL/6项测试证明。
- 详细报告：`docs/backend/StarJump_V2.5_APP动态分组生命周期DDL_A+B一致性静态复核_2026-11-29.md`，commit `14713956455410aadde2f713480ac316b5d12d93`。
- 建议先修正 B 端逻辑模型，再实现 handler；不能把当前 DDL 的 SQLite CI success 等同于 A+B 协议验收通过。
- 本批未修改候选 SQL/Worker，没有 D1/Cloudflare 操作或部署。
