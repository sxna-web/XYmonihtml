# 第762批｜APP DEV-A2 body凭证与安全解析候选验证结果归档

日期：2026-11-30
APP候选分支：`feature/starjump-app-dev-a2-rebuild`
验证提交：`e52a19f3646ae91243977c99da9901658fccda04`
GitHub Actions：run `46424891281`（SUCCESS）

## 本批实际核验

- APP body credentials v1允许空token集合，以支持仅有FREE授权的设备；token本身仍拒绝空白、首尾空格及超长值。
- APP catalog parser对非JSON整数词法（如1.0、1e2）和超过JavaScript safe integer的数值采取拒绝策略。
- HTTP请求成功不再代表目录可应用；`snapshot_complete=false` 时`CatalogResult.ok=false`，调用方应保留本地数据。
- 对应单元测试覆盖FREE-only空token、incomplete snapshot fail-closed。
- Worker候选分支此前已实现对应POST body transport及FREE-only集成测试；Worker run `46423919477`、`46423919502` SUCCESS（隔离候选CI）。

## CI证据

- Run：`46424891281`
- Commit：`e52a19f3646ae91243977c99da9901658fccda04`
- Job：`141869233532`，`rebuild-and-test`，conclusion `success`
- 已通过：DEV-A1源码恢复、overlay应用、迁移测试、Room schema生成、Kotlin unit tests、Release Kotlin compile-only、DEV-A2源码/补丁构建与校验。
- Artifact：`StarJump-6.00.50-DEV-A2-Rebuilt-Candidate`，ID `15379979653`，2,280,988 bytes；另有测试报告artifact ID `15380253755`。
- Artifact为候选源码/补丁交付包，不是APK。

## 状态与边界

已编码、已通过本轮候选CI；未证明真实APP↔Worker端到端、真机、Room instrumentation、真实D1或生产Worker行为。没有合并main、部署、读取Secrets或连接真实D1。

仍未完成：Room原子快照应用与last-known-good事务闭环、H2提交后回执与重启恢复、H3 ACK outbox原始canonical bytes可靠重放、WorkManager完整重试链、tombstone安全清理。H1/H2/H3 canonicalization profile及双端固定向量仍未冻结；Chain raw BLOB strict scan和跨进程SelectionCoordinator仍是清理阻塞。

## 下一步

1. 在候选分支继续核对完整DTO/parser/API调用路径与Room schema/DAO，不以局部测试替代端到端证明。
2. 优先实现并测试不涉及破坏性清理的完整快照原子应用/LKG；严格保持管理员隔离和FREE/CARD语义。
3. H1/H2/H3 canonicalization未冻结前不启用hash驱动清理；H3 cleanup继续BLOCKED。
4. 仅候选分支修改；不连接真实D1、不执行生产SQL、不读取Secrets、不部署、不合并main。
