# 第743批会话｜DEV-A2 H3 Chain引用暂缓清理规则确认

日期：2026-11-30  
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-743  
对应报告：docs/audits/StarJump_APP_DEV-A2第743批H3_Chain引用暂缓清理规则与重试边界_2026-11-30.md

## 本会话目标

根据用户“按你推荐来”的明确选择，将Chain引用保护规则从建议收敛为产品规则，并归档到P2候选协议。

## 实际执行

1. 重新读取仓库AGENTS.md、README、最新AI接手卡、功能基线、开发进度、工具可靠性总方案。
2. 重新读取P2候选规范、第742批H3本地对象所有权审计与第742批会话记录。
3. 核对当前可见证据：ChainBean BLOB引用、DataStore.selectedProxy独立存储、精确remote node map所有权、通用GroupManager.deleteGroup无差别删除整组节点。
4. 用户确认采用“Chain仍引用则暂缓清理”的方案。
5. 更新P2候选规范第12节，定义node/group tombstone阻塞、pending reason、重试触发、ACK门槛和待实现测试矩阵。
6. 新建第743批审计报告与本会话记录；更新总进度和最新AI接手卡。

## 关键决定

- Chain引用存在：保留ProxyEntity、remote map和Chain原内容；pending blocked_by_chain_reference；不生成成功H3、不ACK；引用解除后重试。
- 当前selectedProxy：不静默清除或替换；pending blocked_by_selected_proxy，待用户切换后重试。
- group tombstone：整组fail-closed preflight；出现Chain引用、当前选中节点、未映射本地节点或mapping不一致时整组暂缓，不做部分删除。
- 不自动demote远端组、不自动移动本地节点、不自动修改reserved标记。
- 所有阻塞解除后重新preflight；清理与H3 outbox同Room事务；服务端ACK确认后才完成。
- 这只确认产品规则与候选协议，不表示实现、测试或部署完成。

## 测试/环境

- 本批仅做文档和静态证据复核；未运行任何自动化测试。
- 未连接D1，未执行SQL/PRAGMA/DDL/DML。
- 未读取Secrets/bindings。
- 未修改APP/Worker业务代码、API、DDL、migration、tests或workflow。
- 未部署、未merge/cherry-pick；未生成APK、未真机测试。

## 下一步

将规则细化为H3状态机、Room DAO/事务/outbox设计和对抗性测试矩阵，重点验证Chain引用扫描、selectedProxy竞态、整组preflight、重启恢复及ACK响应丢失。P2仍BLOCKED / NOT FROZEN。
