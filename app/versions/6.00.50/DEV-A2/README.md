# StarJump APP 6.00.50 DEV-A2 重建归档目录

本目录原计划存放历史 DEV-A2 完整源码包与 DEV-A1→DEV-A2 补丁。历史目标文件并未找回；原历史SHA只作旧归档线索，不代表当前重建产物。

## 当前重建状态（2026-11-30）

- DEV-A1已从原始6.00.50源码 + DEV-A1 patch恢复，Actions Run `46362492204` / Artifact `15351530659`，内层源码SHA-256：
  `aec684469db825c323fc90851b386a4c9530e24f3215e69996065c3cdc1d361c`。
- DEV-A2 P1候选位于分支 `feature/starjump-app-dev-a2-rebuild`，overlay目录：
  `app/versions/6.00.50/DEV-A2/rebuild-overlay/`。
- 当前阶段包括V2严格parser、Room v10 additive schema、device/admin/event隔离映射、墓碑与ACK outbox实体/DAO、解析器测试与SQLite迁移测试。
- 最新验证Run：`46370814201`。当前仍在LibCore AAR构建阶段；最新11项JUnit、Roomigrant/KSP/Room compiler和源码/补丁round-trip尚未全部核验。
- 新DEV-A2源码ZIP/PATCH尚未生成可交付Artifact。完成后在本README登记真实文件大小、SHA-256和Actions Artifact ID。

## 历史目标SHA（仅供识别旧归档，不可复用）

- 历史DEV-A2 ZIP SHA-256：`5c3decb10525091c634d3fc6a6c677c708e4c7e34f8e1e674ce97cbb78735d13`。
- 历史DEV-A1→DEV-A2 patch SHA-256：`eb8f95a1919c1815347ae808d207153a5a37800635bd7466f51686801a185868`。

以上SHA不对应当前重建文件。当前候选必须使用新SHA。

## 尚未完成

- 原子快照应用、last-known-good、generation/H2；
- H1/H2/H3双端canonicalization与固定向量；
- 24小时墓碑清理、H3稳定摘要持久化、WorkManager与逐事件ACK；
- FREE/CARD/expiry、手动节点保护与UI接入；
- token query transport双端迁移；
- 完整Gradle APK构建、Room instrumentation、真机与APP↔Worker真实端到端。

本目录候选不是发布APK。未完成上述验收前不得部署或发布。真实D1、Worker生产、Secrets和部署保持保护状态。
