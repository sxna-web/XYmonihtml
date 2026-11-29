# 会话记录｜6.00.50 动态分组 A+B 联合设计

- 日期：2026-11-29
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-V1
- 仓库：sxna-web/XYmonihtml
- 分支：main
- 本记录状态：设计文档已提交；APP/Worker 实现未开始；未测试、未部署。

## 1. 用户本轮最新决定
- 用户纠正此前“保留五个固定槽位”的方向：明确不采用以前方式。
- 用户要求“上面的 AB 结合，继续”。
- 本轮将 A（APP 动态分组/节点同步）与 B（Worker generation/tombstone/24h cleanup/ACK）合并为同一套端到端协议；不再把五个固定槽位当作新分组容器。

## 2. 开始前读取与核查
- 已读取 `AGENTS.md`（blob `52c0ef7f432d587c156083f325647abadc666f39`）。
- 已读取最新 AI 接手卡（blob `73a26d2a985dd330c873104d01472c92f22bdac3`）。
- 已读取工具可靠性总方案（blob `bc574c337386910bd6b160aa89fc429768cd95af`）。
- 已读取功能基线（blob `dc8f6fcc0f3e2f8ac18ccdb638e34ace1fd1386e`）。
- 已读取总进度（blob `e8ccbdbf9a07c71d39e32d6bb44fa355d528fd5a`）。
- 已读取 6.00.50 signing-paused 会话记录（blob `1b81f70aa7811070356f02df190d98b553b71579`）和 APP/Worker 兼容差距审计。
- 确认 APP ZIP 已在 GitHub，blob `176f88023962f27c759157f456cb85e0b295b563`；当前容器没有可编辑源码解压目录，仅有只读审计报告。

## 3. 本轮实际完成
- 新建联合设计：`docs/app/versions/6.00.50/APP_动态分组与服务端生命周期A+B联合实施设计_V1_2026-11-29.md`。
- 设计明确：
  - 废弃五个固定槽、固定订阅 URL、按 displayName 同步；
  - 新增稳定 admin/group/node identity 与远端来源映射；
  - APP Room 动态数据结构、原子同步、last-known-good、手动节点保护；
  - Worker per-admin generation、tombstone、deleteAfter、24h cleanup、ACK；
  - 离线设备 24h 物理清理的可达性边界；
  - FREE/CARD 多管理员来源、UI 标识和验收矩阵。
- 没有修改 APP ZIP/Kotlin/Gradle/Worker/D1/Secrets/Cloudflare。
- 没有运行测试；本批只完成设计与文档归档。

## 4. 测试和部署状态
- 文档写入后需 read-back 校验。
- APP unit/Room instrumentation：未执行。
- Android build/APK signing/device install：未执行。
- Worker handler generation/tombstone/ACK tests：未执行。
- 真实 D1/Cloudflare/Staging：未执行。
- 生产部署：未执行；PR #2 不合并。

## 5. 风险与待完成
- 当前 Worker49 groups API 尚无 generation/tombstone/ACK；APP 端无 groups API caller。
- 需要恢复可编辑 6.00.50 ZIP 源码后才能安全修改 Kotlin/Room/UI；不能凭审计摘录重写源码。
- Worker/D1 schema 需先冻结并做隔离测试；真实 D1 DDL/DML 需另行授权。
- APK 未签名；签名密钥生成继续按用户此前决定暂缓。

## 6. 回滚与下一步
- 本批仅新增文档，回滚只需 revert 本批文档 commit；不涉及运行数据。
- 下一步优先恢复/读取 6.00.50 ZIP 真实源码并按设计第10节第1步开始实施；同时在候选 Worker49 分支建立 generation/tombstone/ACK 的 schema 与 handler 测试设计。
