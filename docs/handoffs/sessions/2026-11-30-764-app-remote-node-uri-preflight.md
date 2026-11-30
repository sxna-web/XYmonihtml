# 第764批会话记录｜远端节点 URI 无日志预解析

日期：2026-11-30
候选分支：`feature/starjump-app-dev-a2-rebuild`

## 实际修改
1. 新增`StarJumpRemoteNodeParser.kt`，直接调用各协议parser，不调用会记录原始URI的通用parseProxies。
2. parseAll对重复node ID、空白URI、未知scheme和解析异常fail-closed；任何一项失败均不返回部分结果。
3. 新增`StarJumpRemoteNodeParserTest.kt`五项JUnit。
4. 更新`.github/workflows/dev-a2-rebuild-validation.yml`显式copy/stage清单，确保parser与test都进入临时Gradle项目、最终patch及source ZIP。
5. 纠正一次误放入main source set的测试文件：已删除错误路径并在src/test正确重建。最终read-back确认错误路径不存在、正确测试路径存在。

## 提交
- Parser初始提交：`d09d19192475ba8d603a493cb16bfe2a85016538`
- 错误路径测试文件删除：`53785c96a5f7269481889aa00ac522f79c9664a1`
- 正确测试路径提交：`b03780cefb4ee7e37d5c014d44b84c16c6241032`
- workflow copy/stage更新：`089bd7ddca52da6a0a6c8fd3c2ca331324d525a4`
- 稳定错误码/不传播底层parser异常信息：`d27a1df7b97cb12d6f0914c9ab55775aa5fd88b4`

## 验证与限制
- GitHub read-back确认parser/test/workflow内容和路径正确。
- Workflow push trigger匹配候选分支和overlay路径；当前工具未提供列出push触发workflow runs的接口，本批run ID/最终结果尚未取得。
- 因此不能宣称新增JUnit通过或编译通过；需要下一轮读取Actions实际结果。
- 不涉及Room、H1/H2/H3、ACK或清理；未连接真实D1、未部署、未merge main。
