# 第711批｜Worker49 系统级网络隔离复核与 SQLite 测试证据校准

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-711
- main HEAD（本批起始）：c3b23212e4aab672771b3d9be7baf77f97e6f29a
- Worker 候选分支：feature/starjump-worker-dynamic-groups-ab
- Worker 候选 HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679

## 1. 本批结论

状态：OS_NETWORK_ISOLATION_UNAVAILABLE / MINIFLARE_SMOKE_NOT_RUN / CANDIDATE_BRANCH_DIVERGED / SQLITE_CI_177_PASS_CONFIRMED。

本批没有找到可用的系统级隔离执行环境。除再次确认 unshare 网络命名空间失败外，还检查了 systemd-run PrivateNetwork，但容器没有以 systemd 为 PID 1、无法连接 system bus，调用失败。因此不安装、不启动 Miniflare/workerd。

本批重新取得 GitHub Actions 完整 Job 日志，逐项校准测试数量：15 + 157 + 5 = 177，全部通过、0失败。该证据只证明候选分支指定提交上的 Node/Mock/SQLite 本地测试通过，不证明 Miniflare、workerd 或真实 Cloudflare D1。

## 2. 必读资料回读

本批重新读取 AGENTS.md、README.md、功能基线、开发进度、工具可靠性总方案、最新 AI 接手卡、第710批报告/会话及 Batch77 D1-HARNESS-ADMISSION-CONTRACT.md。

## 3. OS 级隔离复核

- uid/gid：0/0；Linux 6.18.57 x86_64。
- Node v22.16.0；npm 10.9.2。
- docker、podman、bwrap、iptables、nft、firejail、nsjail 不可用。
- /usr/bin/unshare 存在，但 unshare -n true 失败：Operation not permitted，退出码1。
- /proc/self/ns/net 与 /proc/1/ns/net 均为 net:[4026531833]。
- systemd-run 命令存在，但尝试 systemd-run --wait --pipe --collect --property=PrivateNetwork=yes ... 失败：当前系统未以 systemd 为 init，无法连接 system scope bus；systemctl 状态 offline。
- UID=0不代表具备所需网络命名空间/隔离能力。

结论：当前容器没有可证明的 OS 级禁网能力。Miniflare fetchMock.disableNetConnect() 不能替代 Node 主进程的 OS 网络隔离。

## 4. GitHub Actions 完整日志校准

- Workflow：.github/workflows/worker-auth49-tests.yml
- Workflow blob（候选分支）：6343a0ad0d0d9d1d8fb29e4106de3497b309fd5e
- Run：46295899846
- Job：141449684564
- Job head_sha：69e6d87861c065d03075be92b98b7bd32f7e8679，与候选 HEAD 完全一致。
- Run / Job：completed / success。

从 Job 完整日志逐项读取 TAP 汇总：
- adapter mock tests：15 tests / 15 pass / 0 fail
- Worker handler integration tests：157 tests / 157 pass / 0 fail
- SQLite-backed Worker ACK compatibility tests：5 tests / 5 pass / 0 fail
- 合计：177 tests / 177 pass / 0 fail。

测试命令中的 SQLite 兼容测试使用 Node v22 内置 node:sqlite，单个内存 SQLite 数据库/每测试fixture，不是 Miniflare/workerd，不是真实 D1。

## 5. 现有 SQLite 测试源码边界复核

候选分支文件：backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.sqlite-compat.integration.test.mjs
blob：66acf7af55bc80ce7e55f3a3a0fbbab096b9e8e4。

- 读取并执行候选 migration APP-GROUP-SYNC-002.sql，并创建最小前置表。
- 通过 Worker.fetch 调用真实 Worker handler 的 ACK HTTP 路由。
- ACK hash guard trigger 只在测试fixture创建，不在候选 migration 内。
- 五项测试覆盖首次 ACK 与同 hash 幂等重放、异 hash 冲突仍返回 generic 500、晚到 H3 冲突回滚同批较早 H3/H2 写入、Promise.all 同 hash、Promise.all 异 hash。
- 源码注释明确 Promise.all 在单个同步 SQLite 连接上串行化，不是真正 D1 并发。
- 异 hash guard 是测试夹具，不是线上已实施功能；Worker 当前 generic 500 行为仍在测试中得到确认。

## 6. main 与候选分支文件差异提醒

- main 当前 .github/workflows/worker-auth49-tests.yml blob 为 05a8bb3846a0a9728ce6812f21d1e58b336c0086；只含语法、adapter mock、Worker handler integration 四类步骤，不包含 SQLite 测试步骤。
- 候选分支同路径 workflow blob 为 6343a0ad0d0d9d1d8fb29e4106de3497b309fd5e；增加候选分支 push 触发及 SQLite-backed ACK compatibility 步骤。
- 候选分支上的 177/177 成功证据不可误记为 main 分支已经运行相同测试。
- 第710批已核实 main 与候选分支 diverged（ahead 894 / behind 580）。禁止整体合并候选分支；本批未实施 cherry-pick 或合并。

## 7. D1 / 生产安全边界

- 远端 D1 default-deny。
- starjump-staging 名称不构成隔离证明；截图所示绑定位于 production 页面，禁止用作 disposable D1。
- 不读取/注入任何 Cloudflare token，不修改 Secrets/bindings。
- 不连接真实 D1、不执行 SQL、不访问 Staging/生产、不部署、不 merge。
- compatibility_date=2026-11-22 的用户截图证据沿用第709/710批；flags截图为空只能描述为“截图未显示已配置标志”。
- 不实施 H3 异 hash 409 / H2 同代 hash guard。

## 8. 本批实际操作与未执行事项

已执行：读取强制项目资料、复核 unshare/network namespace/systemd-run、读取候选 SQLite 测试源码与 workflow、读取 Actions Job 完整日志、读取 main workflow 并确认其不含 SQLite 测试步骤。

未执行：Miniflare/workerd 安装启动与 smoke；真实 D1/Cloudflare连接及 SQL；Worker/APP/DDL/API/migration/test/workflow源码修改；Secrets/bindings修改；部署、merge、cherry-pick。

## 9. 第712批第一优先

1. 取得真正 OS 级禁网的独立 Linux VM，或具备 Docker/Podman --network none 且可验证网络命名空间隔离的容器。
2. 若环境具备 systemd，则 PrivateNetwork=yes 也必须实测 namespace 与出站网络不可达；不能仅凭参数存在判定通过。
3. 满足隔离前置后，固定 Miniflare 4.20260730.0，使用显式9模块 ESModule 清单、合成内存 D1、d1Persist=false、cf=false、createFetchMock + disableNetConnect；先执行模块加载、D1读写、外网 fail-closed、实例隔离与 dispose smoke。
4. smoke通过后才评估完整候选 migration 与 Worker ACK 矩阵。仍不接触真实 D1。
5. 候选分支继续禁止整体合并；CI保持离线。