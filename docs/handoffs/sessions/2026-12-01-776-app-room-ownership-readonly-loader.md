# 第776批会话记录｜Room远端ownership只读加载器

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-776
- APP候选分支：feature/starjump-app-dev-a2-rebuild
- APP当前HEAD：8708871cb6cd62d7da1f7b5a761d8e13a46c1fd1
- Worker候选HEAD：7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f

## 开始前读取
已重新读取根目录AGENTS.md、功能基线、工具可靠性总方案、总进度、最新接手卡、第775批报告/会话、第774批Room接线设计、DEV-A2 README、Room entity/DAO、SagerDatabase、Coordinator、Planner、parser/API源码。

## 本会话实际完成
1. 通过GitHub Actions真实run核验第775批阶段A：
   - APP Run 46524356095 SUCCESS，Job 142221281718；
   - Worker Run 46520776000 SUCCESS，Job 142208629426；
   - 下载并解析APP JUnit XML：86项测试，0 failures/errors/skipped；Release Kotlin compile、source/patch round-trip、ZIP integrity与Artifact upload均成功。
2. 下载并校验APP候选Artifact 15428913157：
   - 外层ZIP SHA 3d9bd7be0117141d92f5660751321570da91abbad7e0a37bc6549e9511ac2e09；
   - 内层源码ZIP SHA 70d8bc915e136431db9da9c5afeb20a4fbe5dac5e69025b8306c72009631485c；
   - PATCH SHA 3be893c57ad98a0b5f215b85d8896c40a0d4023a0e9580297bcfa63a1d92d173；
   - Artifact不是APK。
3. Room DAO新增指定device完整group/node map投影与@Transaction只读组合；没有新增Entity/column/index/migration，Room仍v11。
4. 新增StarJumpRemoteOwnershipStore：DAO异常、外部device、无效身份、重复local ID、orphan node map均fail closed；合法空projection可通过；不按name/URI认领。
5. Coordinator.prepare改为自己加载同device显式ownership；先验证deviceId，再strict credentials，再ownership，再Groups V2 fetch/preflight。
6. 新增7项ownership store测试源码；Run #157实际执行7/7 PASS。

## 提交
- DAO：4465fb11ae1111f3e0cabfc69327292c0e3c7ada
- Store：599b9fb82c1c34fa049b8baa0f826ddf862fd43a
- Coordinator：291e67e3d017815ba6db1d76bd64b44e2296e9c2
- Ownership tests / 当前APP HEAD：8708871cb6cd62d7da1f7b5a761d8e13a46c1fd1

## CI状态
- 最新Run #157：46525538238，最终SUCCESS，Job 142225476001；新增7项ownership测试全部通过，93项JUnit总计0 failures/errors/skipped；Room/KSP schema、Release Kotlin compile、source/patch round-trip和Artifact upload均成功。
- Run #154/#155/#156被并发组cancel-in-progress取消；不可当作PASS或FAIL。Run #157 candidate Artifact 15429302450已下载核验，外层SHA 54b3d52a0bcb3ce53cdf322c83b30bb7ed572e83333bb6fd55255b260deb0af8，内层源码SHA 74582567d38135d80031eb1fa6546f1167fd29334e9137443389b9da9889c170，PATCH SHA fa3c9f35b8977de13c9c09cd96d008400b69b9c2686745e10fb470ed3bd64cb5；Artifact仍非APK。
- 下一步可进入Room原子应用独立设计，但不得直接写Room业务数据。

## 未完成
- Room原子应用/H2 receipt同事务、commit后ACK；
- ACK响应device_id/count核验；
- 旧备份导入后的remote map/sync-state恢复语义；
- device ID跨进程一致性；
- local-only absence清理模型；
- Chain raw BLOB strict scanner、SelectionCoordinator与H3 cleanup；
- H1仍CANDIDATE / NOT FROZEN；没有Room业务写入、H2 ACK或H3 cleanup。

## 安全边界
不连接真实D1、不执行SQL/PRAGMA/DDL/DML、不读Secrets、不部署、不merge/cherry-pick；不把CI/SQLite/Node等同真实Room instrumentation、D1、Worker runtime或真机测试；不按名称/URI认领ownership，不删除手动节点/其他来源/其他管理员数据。
