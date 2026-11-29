# 第688批会话记录｜Worker49排序最小补丁草案与APP排序证据边界

- 日期：2026-11-29
- Worker候选HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- Worker.js blob：`8b91ea34c185c80d855fb9670ed21b3e44ef8d2e`
- integration test blob：`709ca3d316a5de69bc0f19b57cbd78fa205aa7de`
- APP动态分组分支HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`
- 本批：只读核对 + 补丁草案，无代码修改。

## 实际执行
1. 读取AGENTS、README、功能基线、开发进度、最新接手卡、可靠性总方案、第687批审计。
2. 读取APP A+B联合设计、6.00.50静态安全审计、版本交付报告、DEV-A2 README。
3. 核对APP分支完整tree：376 entries、truncated=false；没有app/src或app/starjump_work源码路径。
4. 重新读取Worker49节点、V2/legacy groups、CARD、FREE、tombstone SQL原文与integration test mockDb。
5. 形成只追加稳定tie-break的SQL草案和T1-T4回归测试方案。

## 关键结论
- APP设计确认远端身份按admin/group/node ID，不按名称；但没有证明UI/DAO是否自行排序。
- APP实际二次排序行为未知；DEV-A2源码本体仍不可读。
- Worker候选SQL缺少node/group/event唯一最终排序键；精确补丁候选见第688批审计报告。
- 节点2001截断边界、CARD provenance去重、FREE scope、tombstone过滤必须有回归测试。
- mock SQL字符串测试不能替代SQLite真实执行排序测试。

## 未执行/未修改
- 未改Worker/APP代码或测试；未运行Node/SQLite/CI/Android/Room/真机/D1/Worker runtime/Staging/生产。
- 未执行DDL/DML；未改Secrets/bindings；未部署/merge。
- 未读取DEV-A2 ZIP/PATCH bytes，未复算SHA；未要求用户重复上传。

## 下一步
先取得DEV-A2可读Kotlin排序、Room query、hash canonicalization源码；然后冻结APP/Worker顺序兼容，再将本报告SQL和T1-T4测试方案转为候选分支最小补丁。未完成源码核验前不单边提交业务代码。
