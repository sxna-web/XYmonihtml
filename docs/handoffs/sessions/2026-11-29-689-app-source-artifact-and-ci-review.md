# 第689批会话记录｜6.00.50基线源码工件恢复与排序/CI复核

- 日期：2026-11-29
- main起始HEAD：`2791d2b78b8b8ce7f4e94510095d71234d1f8a2e`
- APP分支HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`
- Worker分支HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`

## 本批实际工作
1. 读取AGENTS、README、功能基线、开发进度、最新AI接手卡、可靠性总方案、第688批报告与会话。
2. 读取6.00.50 APP基线交付报告、DEV-A2 README、source-inspect/source-export/source-audit/build workflows。
3. 从Actions run `46250684161` 找到并下载Artifact `15305393954`（Source-Extracted-ReadOnly），2,317,256 bytes，工件ZIP SHA-256 `40f91b3731832441859f333fda075dac769318c0dba2a2ec7b3adc9be2121347`，622 entries。
4. 核实source-inspect workflow固定读取原始6.00.50 ZIP并校验SHA `1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`；该Artifact不是DEV-A2。
5. 直接读取原始基线Room DAO与GroupFragment：groups、nodes均按本地userOrder取数；GroupAdapter依该列表顺序显示并支持本地拖动排序。
6. 核实Worker最新CI run #286 / `46273082184`，head与当前候选HEAD一致；150/150 handler integration PASS，Worker syntax及多项隔离SQLite/schema测试步骤PASS。

## 结论
- 取得了可读的6.00.50原始基线源码证据，确认基线APP展示顺序主要由Room userOrder控制。
- 这不是DEV-A2源码，不能推断DEV-A2动态目录Repository/DAO/UI排序或hash canonicalization。
- Worker候选HEAD当前CI已到150项通过，但没有本轮排序tie-break专项测试。
- 第688批排序补丁仍待DEV-A2真实源码/hash行为核验，不实施单边变更。

## 未执行
- 未改Worker/APP业务代码、测试、DDL/DML、Secrets/bindings。
- 未运行新测试或新CI（读取的是已有run #286结果）。
- 未执行真实D1/Worker runtime、Android Gradle/Room/真机/Staging/生产；未部署/merge。

## 下一步
继续获取DEV-A2实际源码或相关新Artifact线索；重点核验动态分组DTO、Room映射/排序、snapshot/result hash canonicalization及ACK时序。若仍无A2本体，保持排序补丁待实施状态。
