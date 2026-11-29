# 第684批会话记录｜APP 动态目录哈希规范与 DEV-A2 源码证据边界审计

- 日期：2026-11-29
- 对应报告：`docs/audits/StarJump_APP动态目录哈希规范与DEV-A2源码证据边界审计_第684批_2026-11-29.md`
- 本批目标：核实 APP snapshot_hash/result_hash canonicalization 与 Worker ACK 的真实契约；确认 DEV-A2 可读源码证据边界。
- 用户要求：继续推进星跃 APP 动态分组 A+B；不要求用户重复上传已经存在的材料；每批持续归档。

## 实际操作

1. 读取 main 的 `AGENTS.md`、`README.md`、功能基线、开发进度、最新 AI 接手卡与可靠性总方案。
2. 重新读取 GitHub 分支列表：main 为 `17259601124f0aec39c39394fa4d7b1297c07413`；Worker 候选分支 HEAD 为 `f5bf5c02b71c4dc381e72531da4ec3bf09573b40`。
3. 检查 main 的 DEV-A2 目录树：目前只有 `app/versions/6.00.50/DEV-A2/README.md`，没有 ZIP/PATCH blob。README 中的大小/SHA 是预期身份信息，未下载二进制并复算。
4. 读取 DEV-A2 实施记录与 APP↔Worker V2/ACK 逐字段审计。记录只描述 Room commit 后 ACK、最多100条分批和 WorkManager 延迟清理；没有提供 canonicalization 源码或固定向量。
5. 静态读取 Worker49 ACK Handler：snapshot_hash/result_hash 仅校验 64 位 hex 并保存；未重新计算内容 hash。ACK 写入使用 INSERT OR IGNORE，异 hash 重放当前也会返回成功计数。
6. 读取候选 DDL：sync state 主键为 device/admin；event ACK 主键为 device/event，保存 result_hash。无本批 DDL修改。

## 结论/决定

- snapshot_hash 与 result_hash canonicalization 仍未核实，不能冻结。
- 不能在 APP 端同 event 重试 hash 稳定性未证明前，直接把 Worker 异 hash 重放改为 409。
- 如后续采用异 hash 409，必须在同一 D1 batch 内断言旧 ACK 不存在或 hash 相等，不能仅做前置 SELECT。
- Worker 当前 ack_count/applied_admin_count 为请求数组条目数，不是数据库新增行数或逐 event 回执。
- 保持 FREE/过期 token 的 ACK 授权边界，不扩大 Groups/Links 读取权限。
- DEV-A2 ZIP/PATCH 本体当前未在 main DEV-A2 目录中出现可读 blob；不据此推断用户从未上传，不要求重复上传。

## 测试与环境

- 执行：GitHub 文件/树读取与静态源码审计。
- 未执行：Node integration、node --check、新 CI、Android Gradle、Room instrumentation、真机、真实 D1、Worker runtime、Staging/生产。
- 未修改 Worker/APP 业务代码、测试代码、DDL/DML、Secrets/bindings；未部署、未 merge。
- 没有本批新 CI 结果；此前 #286 / run `46273082184` 是第682批测试代码的成功证据，不是本批测试。

## 风险与下一步

- 主要风险是 canonicalization 未冻结造成合法重试 hash 漂移，或服务端把异 hash 误判为成功。
- 下一步先获取/读取 DEV-A2 真实源码中 hash 生成、Room commit、ACK request/response 处理代码；若本体仍不可读，需基于现有材料继续保持未验证状态，不伪造源码结论。
- 取得源码后建立 APP/Worker 同一组 canonical bytes + SHA-256 固定向量；再评审异 hash 409、批次响应和本地 pending 状态机。
- 回滚：仅本批文档归档提交可 revert；无业务数据变更。
