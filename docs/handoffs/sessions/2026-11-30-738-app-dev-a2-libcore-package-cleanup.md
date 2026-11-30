# 第738批会话｜DEV-A2 Kotlin通过与LibCore打包副产物清理

日期：2026-11-30  
候选分支：`feature/starjump-app-dev-a2-rebuild`  
报告：`docs/audits/StarJump_APP_DEV-A2第738批Kotlin测试通过与LibCore打包副产物隔离修复_2026-11-30.md`

## Run 29
Run `46372183248` / Job `141691341215` 最终FAIL，但失败发生在源码/PATCH目录比较阶段。此前DEV-A1恢复、Python迁移测试、SDK、LibCore构建、KSP、JUnit与release Kotlin compile均成功。JUnit测试命令BUILD SUCCESSFUL；12项测试通过，说明第737批两个JSON fixture修复生效。
失败日志唯一明确差异：`Only in .../project/libcore: libcore.aar`。它是`./run lib core`生成的构建产物，非源码差异。

## 本批修复
候选workflow新增清理`$PROJECT/libcore/libcore.aar`。文件旧blob `b64b957a48662edd09c54c62373859e0c25203dc`，新blob `0c8d64d607e4a660cb4c1efd7c16e555e41f52ec`；提交 `ec8e40d20ef023f99dfd3b5bf08b19c9b2079b6b`。GitHub read-back确认。

## Run 30
新run `46373258128`，Job `141694774499`，head即上述workflow修复提交。最后核验仍为in_progress，尚未有最终结果或DEV-A2候选Artifact。

## 下一步唯一首要任务
核验Run 30；通过则下载/检查候选ZIP、PATCH、SHA256SUMS，执行Artifact本体校验；若失败按日志首个失败点修复。P1不等于完整DEV-A2。

## 永久边界
只用6.00.50 DEV与校验过的DEV-A1恢复Artifact；不覆盖原始ZIP/DEV-A1；不连接真实D1、不执行SQL/PRAGMA/DDL/DML、不读Secrets、不改Worker/生产、不部署、不merge/cherry-pick。Room instrumentation、真机和APP↔Worker真实端到端未验。
