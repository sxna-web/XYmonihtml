# 第764批｜APP DEV-A2 远端节点 URI 无日志预解析与构建接入

日期：2026-11-30
候选分支：`feature/starjump-app-dev-a2-rebuild`
最新业务代码提交：`d27a1df7b97cb12d6f0914c9ab55775aa5fd88b4`
构建工作流更新提交：`089bd7ddca52da6a0a6c8fd3c2ca331324d525a4`

## 本批实现

新增：
- `app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpRemoteNodeParser.kt`
- `app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/test/java/io/nekohasekai/sagernet/starjump/StarJumpRemoteNodeParserTest.kt`

解析器特点：
- 对每个远端RemoteNode解析为恰好一个AbstractBean，覆盖与基线parseProxies一致的节点URI协议族：sn、SOCKS、HTTP(S)、VMess/VLESS、Trojan/Trojan-Go、SS、Naive、Hysteria 1/2、TUIC、AnyTLS。
- 不调用通用`parseProxies()`，避免其现有原始URI日志输出。
- 拒绝空URI、首尾空白/URI内部空白、未知scheme。
- 解析异常只向调用方返回稳定错误码，不传播底层parser message，避免异常消息携带原始URI。
- `parseAll`先拒绝重复远端node ID；任意节点解析失败时整体抛错，不返回部分列表。
- 此组件只做预解析，不触碰Room，不创建ProxyEntity，不更新映射、不写H2、不发ACK、不做删除。

测试新增5项：
1. SOCKS单节点成功解析；
2. 未知scheme拒绝；
3. URI首尾空白拒绝；
4. 任一节点失败时整批预解析失败；
5. 重复remote node ID在解析前拒绝。

## 构建工作流修正

发现DEV-A2 workflow显式列出overlay copy与git stage文件清单；只新增Kotlin文件而不改workflow会造成新文件未进入临时项目和patch。
已更新`.github/workflows/dev-a2-rebuild-validation.yml`：
- 复制新parser进入恢复源码；
- 复制新JUnit进入test source set；
- 将两文件纳入git add，确保patch/source ZIP包含它们。
- workflow原有push路径覆盖整个rebuild-overlay目录，候选分支push会触发验证。

## 验证状态

- GitHub read-back确认两个新文件存在于正确overlay路径。
- read-back确认workflow同时包含parser copy、JUnit copy及两个git stage路径。
- 当前没有取得本批新提交对应的Actions run/job最终结论；不得声称JUnit或Kotlin编译已通过。
- 新增测试尚待Actions执行。上一次成功run `46424891281` 只覆盖此前提交，不覆盖本批新增代码。

## 重要边界

- 未连接Room；本批不代表快照已应用。
- 未生成H1、未写H2、未发送ACK；P2 v0.1仍未冻结。
- 未实现snapshot repository、atomic Room transaction、LKG、generation guard、H2 outbox调用链或H3 cleanup。
- 未修改Worker、真实D1、Secrets或生产配置；未部署、未合并main。
