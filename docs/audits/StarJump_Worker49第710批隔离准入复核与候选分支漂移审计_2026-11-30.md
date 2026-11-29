# 第710批｜Worker49 隔离准入复核与候选分支漂移审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-710
- main HEAD：95e523296a1c8221aab8695ace87f8ad6ee631fa
- Worker 候选分支：feature/starjump-worker-dynamic-groups-ab
- Worker 候选 HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679

## 1. 本批结论

状态：OS_NETWORK_ISOLATION_UNAVAILABLE / MINIFLARE_SMOKE_NOT_RUN / CANDIDATE_BRANCH_DIVERGED / SQLITE_CI_CONFIRMED_ONLY。

本批没有找到可在当前执行环境中安全运行 Miniflare/workerd 的 OS 级网络隔离能力；未安装或启动 Miniflare。新增核实的关键风险是候选分支与 main 已大幅分叉，禁止整体合并。

## 2. 当前执行环境复核

实际命令输出：
- UID/GID：0/0；Linux 6.18.57 x86_64。
- Node：v22.16.0；npm：10.9.2。
- 可执行文件检查仅发现 /usr/bin/unshare；docker、podman、bwrap、iptables、nft、firejail、nsjail 均不可用。
- unshare -n true 失败：unshare failed: Operation not permitted，退出码 1。
- /proc/self/ns/net 与 /proc/1/ns/net 指向同一个 network namespace：net:[4026531833]。
- UID=0不代表具备CAP_SYS_ADMIN/网络命名空间能力；当前实际创建隔离网络命名空间失败。

结论：不能在当前容器内安装/启动 Miniflare 或 workerd 来做真实运行时 smoke。Miniflare v4 fetchMock.disableNetConnect() 只限制 Worker fetch，不限制 Node 进程自身网络；不能替代 OS 级隔离。

## 3. 候选分支与 main 漂移核验

GitHub compare：main...feature/starjump-worker-dynamic-groups-ab。
- 状态：diverged。
- 候选分支 ahead：894 commits。
- 候选分支 behind：580 commits。
- merge base：665c978e4e8d847d6700217175187e3c5a5c7c52。
- main HEAD：95e523296a1c8221aab8695ace87f8ad6ee631fa。
- 候选 HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679。
- compare 文件差异中 Worker.js 显示 2,869 additions / 626 deletions，另含多批次 worker、数据库候选迁移、workflow、文档和测试文件。

安全决策：
- 禁止将该候选分支整体 merge 到 main。
- 不得为了获得 Miniflare 测试而把大分叉分支合并或 cherry-pick 整批提交。
- 后续若需把某个独立修复带回 main，必须先确定最小提交/文件范围，单独审查依赖与回归，不在本批实施。

## 4. GitHub Actions 现有证据

重新读取候选分支 workflow：
.github/workflows/worker-auth49-tests.yml
blob：6343a0ad0d0d9d1d8fb29e4106de3497b309fd5e。

该 workflow 只执行：
- Worker.js ES module syntax check；
- adapter syntax check；
- adapter mock tests；
- Worker handler integration tests；
- Node 内置 SQLite ACK compatibility tests（local-only）。

GitHub Actions 精确 head_sha 匹配：
- Run：46295899846
- Job：141449684564
- head_sha：69e6d87861c065d03075be92b98b7bd32f7e8679
- Run / Job：completed / success
- 各步骤（含 SQLite-backed ACK compatibility tests）均 completed / success。

已有项目记录统计该 run 为 177/177 tests passed、0 failures；本批重新取得的 Actions Job API 只直接确认各步骤成功，不从步骤状态额外推导真实 D1 或并发能力。

测试边界：
- 这是 GitHub-hosted Ubuntu Runner 上 Node/Mock/SQLite 本地测试。
- SQLite Promise.all 测试使用单个同步 SQLite 连接，按串行语义执行；不是真正并行 D1 事务。
- 不证明 Miniflare/workerd、托管 Cloudflare D1、Staging 或生产行为。
- workflow 不安装 Miniflare，不访问 Cloudflare，不需要 D1 凭据；保持现有 CI 范围，不新增联网探针或联网依赖安装步骤。

## 5. 生产运行时截图证据沿用第709批

- 用户截图显示 Worker starjump-api-staging 的 production Runtime compatibility_date 为 2026-11-22。
- compatibility_flags 区域截图为空，仅能记录“截图未显示已配置标志”。
- Deployments 截图显示 active version 短 ID a6e94146、流量 100%；与 Runtime 日期分属不同页面，未取得完整 version detail JSON，不宣称逐版本 API 级关联。
- 同一 production 页面绑定 DB → starjump-staging；生产环境一律拒绝作为 disposable D1，不能因数据库显示名带 staging 而放宽 Batch77。

## 6. Batch77 与安全边界

继续严格遵守 D1-HARNESS-ADMISSION-CONTRACT：
- 远端 D1 default-deny；无默认数据库、binding、凭据、环境或fallback。
- Production 一律拒绝；真实 D1 未获本次明确独立授权前不连接、不执行 SQL。
- 不读取或修改 Secrets/bindings。
- 不部署、不 merge。
- 不增加联网 CI 探针或远端 D1 凭据。
- 不实施 H3 异 hash 409 / H2 同代 hash guard；APP 双端跨进程 hash 稳定性证据不足。

## 7. 本批实际变更与测试

- 只读读取 GitHub 仓库资料、候选分支、compare 和 Actions run/job。
- 在当前执行容器运行身份、版本、可执行文件、network namespace 检查。
- 未修改 Worker.js、APP、DDL、API、候选 migration、测试源码或 workflow。
- 未安装/启动 Miniflare/workerd；smoke 未运行。
- 未连接 Cloudflare 或真实 D1；未执行 SQL。
- 未修改 Secrets/bindings；未部署/merge。

## 8. 第711批接手任务

1. 需要真正 OS 级禁网的独立 Linux VM 或 Docker/Podman 容器，运行时网络模式必须可验证为 none；不要在当前容器中绕过失败的 unshare。
2. 取得该隔离环境后，固定 Miniflare 4.20260730.0，显式加载 9 个 ESModule，使用合成内存 D1、d1Persist=false、cf=false、createFetchMock + disableNetConnect；先做模块加载、D1读写、外网 fail-closed、实例隔离与 dispose smoke。
3. smoke 通过后才评估完整候选 migration 和 Worker ACK 矩阵；仍不得接触真实 D1。
4. 若无隔离环境，不再重复无变化的安装尝试；保留阻塞状态，继续只读审计并禁止候选分支整体合并。
