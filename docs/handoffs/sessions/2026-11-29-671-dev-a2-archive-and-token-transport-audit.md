# 第671批｜DEV-A2 归档再定位与 Worker49 凭证传输安全评估

日期：2026-11-29  
仓库：`sxna-web/XYmonihtml`  
APP 基线：6.00.50 DEV  
Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`  
Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`

## 1. 本批目标
在第670批协议审计后，继续尝试定位 DEV-A2 ZIP/PATCH 本体；如仍不可读，推进不依赖 APP 二进制的 Worker token transport 安全评估，不擅自改变协议。

## 2. 实际操作与结果
- 重新读取 AGENTS、README、功能基线、开发进度、最新接手卡、工具可靠性总方案、第670批会话记录、DEV-A2实施记录、DEV-A2归档README、V2协议文档。
- 核验 GitHub 8 个分支列表及 Worker 候选 HEAD；HEAD 仍为 `548c250f826c6bf371304a006e1fc87a6ee341af`。
- 检查 main 的 `app/versions/6.00.50/DEV-A2/` 目录：只返回 README，未见 ZIP/PATCH。
- 检查 PR #2 正文及 64 条评论：未找到 DEV-A2 二进制附件或 user-attachments 下载链接。
- 对 Library 执行三个目标查询（DEV-A2 ZIP 精确名称、A1→A2 patch、APP动态同步源码），未检索到相关文件；命中项为无关文件。
- 再次检查 GitHub DEV-A2 commit search；可见命中主要是 README、实施记录与审计记录，不是二进制归档。
- 读取 Worker49 当前 Worker.js 与 integration tests。确认 V2 GET 与 ACK handler 均从 URL query 的重复 token 参数取 entitlement bearer token；当前主路由为 GET `/api/app/groups` 和 POST `/api/app/groups/ack`，无 header/body token 集读取实现。
- 新增安全评估报告：`docs/audits/StarJump_APP_DEV-A2归档再定位与Worker49凭证传输安全评估_第671批_2026-11-29.md`。

## 3. 关键发现
- DEV-A2 二进制本体仍未在当前 GitHub 目标目录、可检索分支树、PR #2 正文/评论或 Library 搜索中定位。不得推断用户从未上传，不得要求用户重复上传；若后续出现新的 SHA、路径或附件链接，按证据继续核验。
- DEV-A2 README 中预期最终 ZIP 身份：2,432,258 bytes / SHA-256 `5c3decb10525091c634d3fc6a6c677c708e4c7e34f8e1e674ce97cbb78735d13`；PATCH：136,676 bytes / SHA-256 `eb8f95a1919c1815347ae808d207153a5a37800635bd7466f51686801a185868`。当前无法对不可读二进制重新计算 SHA。
- 当前 Worker token query 传输风险是凭证可能进入 URL 日志；没有 Cloudflare 日志证据，不能声称已经泄露。
- 评估了 Header 与 POST JSON body 方案；建议优先评审 POST JSON body，但不冻结、不实施。原因是 100 个 token 可能使 Header 受限，必须 APP/Worker 双端同步迁移；现有 GET query 入口需保留兼容窗口。
- Worker 仅校验 snapshot_hash/result_hash 的 64 位 SHA-256 hex 格式并存储，不重新计算客户端快照；因此不能宣称服务端验证了快照内容完整性。DEV-A2 canonicalization 仍待源码核验与固定向量。
- FREE-only 设备仍必须从服务端已有 FREE grant 推导 scope；不能强制要求 active CARD token。

## 4. 文件与提交
- 安全评估报告：`docs/audits/StarJump_APP_DEV-A2归档再定位与Worker49凭证传输安全评估_第671批_2026-11-29.md`
- 报告提交：`8d0678986f34f9bee891b22a122bbe9c76af40d3`
- 后续会话记录、总进度和最新接手卡待本批继续更新并 read-back。

## 5. 测试与环境边界
- 本批仅做 GitHub 文件/分支/PR/提交检索、Library 检索与源码静态检查。
- 无 APP/Worker 业务代码修改，因此无新 CI；最近候选 CI 仍为 Run #284 / `46263415153`，Worker integration 146/146、Worker syntax PASS。
- 未执行 Android Gradle、Room instrumentation、真实 D1、Worker runtime、Cloudflare 日志读取、APP 真机、Staging/生产 E2E。
- 未执行 DDL/DML、部署、Secrets/bindings 修改或 PR merge。

## 6. 回滚与下一步
- 本批仅新增文档，无业务代码回滚需求；如需撤销文档，可单独 revert 本批文档提交。
- 下一步先重新检查 DEV-A2 是否出现可读取的文件/新路径/附件线索；一旦可读，核验 ZIP SHA、patch apply，再检查 Room atomic commit、LKG、空分组、ACK-after-commit 和 hash canonicalization。
- token transport 需待 APP 本体可读后，形成双端迁移补丁与兼容测试；未经确认不得单边改 Worker route。
- 保持 Worker 候选分支独立，不 merge、不 deploy、不触碰真实 D1。


## 归档定位补充复核

首次记录后补查 PR #1（0 条评论）及 conversation + Library 搜索，仍未找到 DEV-A2 ZIP/PATCH；命中项为无关模拟后台 HTML。继续保留“不证明用户从未上传、不要求重复上传”的边界。
