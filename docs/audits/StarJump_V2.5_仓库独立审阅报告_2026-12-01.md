# 星跃管理平台 V2.5｜仓库独立审阅报告（2026-12-01）

> 审阅方：独立第三方 AI（非本项目既有批次执行者）
> 审阅时间：2026-12-01 16:10–16:30（Asia/Shanghai）
> 审阅基线：`main` @ `d4b026575501e3de12bc2b56e235dda713875001`
> 分支核对：`feature/starjump-app-dev-a2-rebuild` @ `dfa29264fc73261267e25a585540e0a2f1002b36`；`feature/starjump-worker-dynamic-groups-ab` @ `7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f`
> 审阅范围：仓库结构、文档体系、测试证据、CI、安全边界、APP/Worker 产物形态、许可与交付链路
> 边界声明：本次**未**修改任何业务代码、SQL、DDL、Worker、APP 源码、CI 配置；**未**连接真实 D1 / Cloudflare / Staging / 生产；**未**读取 Secrets；**未**合并或 cherry-pick 任何候选分支。本报告只新增本文件。

---

## 0. 结论摘要

工程素养与安全意识整体处于中上水平：状态分级严格、测试真实可跑、生产边界清晰、安全实现有底子。真正制约交付的不是功能，而是**仓库形态与流程开销**：

1. `main` 当前带有 **14 个失败测试**，且没有覆盖全仓的 CI 门禁；
2. 号称“不可变快照”的候选目录已经发生交叉覆盖，测试与代码不同源；
3. 事实源（最新接手卡、总进度）是纯追加式文档，已达 101KB / 500KB 量级，内部自相矛盾，且嵌入的 HEAD 已过期；
4. `ADMIN_TOKEN` 这条 legacy 通道可以执行生产 DDL，与仓库自定的 default-deny 边界冲突；
5. 代码不以可构建仓库形态存在（APP 为 ZIP + overlay + Python 补丁脚本，Worker 为 34 个整目录快照），导致 review / bisect / blame 全部失效。

在三个 AI 并行作业的当下，第 1、3 两条会**直接放大冲突**：不同会话读到不同版本的事实，产出互相覆盖。

---

## 1. 项目定位

- 产品：星跃（StarJump）代理订阅管理平台。后端 Cloudflare Worker + D1；管理端为单文件 HTML（自述“前端模拟版”，数据存 localStorage）；客户端为 NekoBox / SagerNet 的 GPLv3 fork，重命名为 `com.xingyue.app`，版本基线 6.00.50 DEV。
- 业务模型：超管 / 管理员 / 用户三级，卡密激活 VIP，分享码绑定，动态节点分组 A+B（generation / tombstone / 24h cleanup / ACK），FREE 授权，订阅转换与节点同步。
- 作业方式：按“批次”推进，批次号已到 790+；每批产出会话记录、审计报告、接手卡追加与进度追加。

---

## 2. 值得肯定（有证据）

1. **状态纪律真实存在**：`TESTED_PASS` / `CANDIDATE` / `NOT_DEPLOYED` 区分明确，未发现把 CI 通过写成部署成功的表述。
2. **测试不是空壳**：`IDENTITY-66` 的 23 项隔离测试本地实跑全绿，用例覆盖跨设备重放、冒充、免费组越权、密钥缺失 fail-closed 等真实攻击面。
3. **安全实现有底子**：`identity-token.mjs` 使用 HMAC-SHA256，密钥长度 ≥32 字节校验，TTL 上限 23h，绑 `deviceId`，允许 60s 时钟偏移，缺密钥一律 fail-closed，base64url 解码有正则前置校验。
4. **生产保护边界被写进规则并执行**：真实 D1 default-deny、Artifact SHA-256 双向核验、禁止读取 Secrets、禁止未经授权部署。
5. **版本号推导可核对**：`nb4a.properties` `VERSION_CODE=72`，`buildSrc/Helpers.kt` 中 `verCode = VERSION_CODE * 5`，CI 断言 APK `versionCode=360`，三者一致（此项为核对通过，非缺陷）。
6. **许可起点正确**：fork 保留了上游 GPLv3 LICENSE（`Copyright (C) 2021 by nekohasekai`），未删署名。

---

## 3. P0 问题（建议本轮优先处理）

### P0-1 `main` 带红：301 项测试中 14 项失败，且无全仓门禁

实测：

```
node --test <全部 18 个 *.test.mjs>   → tests 301 / pass 287 / fail 14
按目录复跑：
  V2.5-DEV-B1-CORE-AUTH-48  → 19 pass /  5 fail
  V2.5-DEV-B1-CORE-AUTH-49  → 19 pass /  5 fail
  V2.5-DEV-B1-CORE-AUTH-50  →  8 pass /  4 fail
其余 15 个目录              → 全绿
```

失败样例：

```
Worker handler allows active trial group creation          403 !== 201
Worker handler rejects cross-owner group update ...        404 与 403 不符
cross-owner APP card disable is rejected by owner lookup   403 !== 404
```

**根因是快照目录互相覆盖，不是产品逻辑回归：**

- `CORE-AUTH-50/app-links-cards-handler.test.mjs` 第 3 行 `import worker from "../V2.5-DEV-B1-CORE-AUTH-49/Worker.js";` —— 候选目录不闭合，跨目录引用了一个会被后续批次改动的“不可变”快照。
- `CORE-AUTH-48` 与 `CORE-AUTH-49` 的 `worker-handler.integration.test.mjs` **md5 完全相同**（`5b73e29d…`），而两者的 `Worker.js` 不同（`10b2ead0…` vs `d2df543a…`）。即：测试文件被跨批次回灌，48 目录已不再是自洽版本。

**为什么没人发现**：33 个 workflow 各绑定一个目录，`push.paths` 只匹配本目录，全仓没有任何一个 job 会跑全部测试。

**建议**：新增唯一门禁 `ci/all-tests.yml`（`node --test` 全量 + `pytest`），设为 required check；对上述三目录先做“恢复自洽或标记 deprecated 并移出测试发现范围”，不允许 `main` 长期带红。

### P0-2 事实源失效：接手卡是追加式日志，不是索引

实测 `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-12-01.md`：

```
101,226 bytes / 972 lines / 110 个二级标题 / 56 个不同批次 / 27 处“唯一首要任务”
第 65 行：“## 当前接手状态（以第782批为准）”
第 82 行：APP HEAD 写作 b9841d5e…，实际分支头为 dfa29264…
文件内同时存在第 782、783、784、785、786、789、790、791 批段落，顺序不单调
标题重复：`## 永久安全边界` ×2、`## 最新批次` ×2
```

`docs/星跃管理平台V2.5_开发进度与测试验收记录.md` 已达 **500,486 bytes / 3826 行**，同样是只追加的流水。

**后果**：三个 AI 并行时，各自读到的“当前状态”必然不同；嵌入文档的 HEAD / 分支 / Artifact ID 会在提交后几分钟内失效。这解释了仓库里为何反复出现“以下事实覆盖……旧记录”的更正段。

**建议**：新建 30 行以内的 `STATUS.md` 作为唯一事实源（当前阶段、各分支 HEAD、阻塞、下一步、最后更新人），接手卡降级为“索引 + 最近 3 批链接”并冻结追加；历史流水保留为归档，不再作为可读入口。

### P0-3 “不可变快照”目录模型已经不成立

- Worker 侧：`backend/worker/` 下 34 个整目录快照（`…-47` 到 `…-85`），每批把整个 Worker 复制一份。同一文件在多个目录出现不同版本，且被跨目录引用（见 P0-1）。
- APP 侧：`app/versions/6.00.50/` 下为 `2.36MB ZIP` + `DEV-A1/2.4MB ZIP + patch` + `DEV-A2/rebuild-overlay/*.kt`（4552 行 Kotlin / 23 个文件）+ `dev-a2-tests/*.py` 补丁脚本（如 `patch_v2ray_core_uri_parser.py`、`apply_jvm_socket_reflection_fix.py`）。
- 仓库 27MB 中约 **12MB 是整包二进制**（4 个 ZIP ≈ 9.4MB + 2 个 HTML ≈ 1.9MB + 原始目录 0.6MB）。

**后果**：无法 `git diff` 看语义变更、无法 `bisect` 定位回归、无法 `blame` 追责任；每次改一行都要重打 2.4MB 包；ZIP 一旦进入 history，克隆体积只增不减。

**建议**：`backend/worker` 收敛为单一源码树 + git tag 标记批次；APP 源码直接入库（或 LFS/submodule），ZIP 移到 Release 附件；overlay 转为真正的分支 + 常规 diff。

### P0-4 `ADMIN_TOKEN` 可执行生产 DDL，与 default-deny 边界冲突

`原始StarJump_V1点0_Final-zip-26-11-25-14:56/Worker.js`：

- 第 4103 行 `/api/super/migrate`：`CREATE TABLE` / `ALTER TABLE` / `CREATE INDEX` 的全部语句；
- 第 5510 行注释：“允许 ADMIN_TOKEN（legacy）作为兜底：登录异常时也能把表建好”，判定条件为 `ctx.isSuper`，而 legacy 通道会把 `isSuper` 置真（第 222 行）；
- 多处 `catch {}` 静默吞错（如 `ADD COLUMN` 失败仅忽略）。

**后果**：一个静态 token 泄露 = 生产库结构可被任意追加/修改；这与 Batch77 写入的“真实 D1 default-deny、不执行 DDL”直接矛盾，也使“迁移必须走审批”失去技术强制力。

**建议**：HTTP 侧只保留 `GET /api/super/schema-status`（只读）；DDL 统一走离线 runner（`tools/database_migrations/` 已具备 checksum 与 schema_diff）；同时评估 HMAC 令牌是否需要 nonce/重放缓存（当前仅靠 TTL + 设备绑定）。

---

## 4. P1 问题

1. **交付终点缺失**：签名暂停后 `.github/workflows/starjump-app-650-build.yml` 明确不导出 APK，但 `README.md` 仍写着“Artifact 已下载 17MB、校验通过”。文档与流程状态不一致，易被下一个会话误读为“已有可安装包”。
2. **GPLv3 合规缺口**：LICENSE 保留，但缺 NOTICE（上游 SagerNet/NekoBox 归属）、缺“修改声明”、缺分发时的源码获取入口。一旦对外分发 APK，这三项是硬义务。
3. **文档污染不可逆**：Staging 主机名在库里存在两种拼写（`…synahcoo.workers.dev` 与 `…synahcooo.workers.dev`），错误拼写出现在 3 份文档；两个后台 HTML 文件名为 1.4.60 / 1.4.61，文件内部还含 V1.4.52 与 V1.4.54 三个版本号；`README.md` 引用的 `CHANGELOG.md` 不存在。
4. **CI 与供应链卫生**：33 个 workflow 基本是“每批一个”，应合并为 3–4 个（模块 × 触发）；`actions/checkout@v4` 等全部 pin 到 tag 而非 commit SHA；全仓无 `package.json`、无 lint、无类型检查、无依赖更新机器人。

---

## 5. P2 问题

1. 根目录堆放 `StarJump-6.00.47/48-source.zip`、两个 1MB 级 HTML、`原始StarJump_V1点0_…/`（内含 286KB `Worker.js` 与 `index.html`），无 `.gitattributes`。
2. 一批一会话记录（158 份）+ 一批一审计（177 份），平均 4.2KB/份；批次号 4 天推进到 790+，单批产出中出现大量“仅为文档”的提交，文档量与代码量（overlay 4552 行）严重失衡。
3. 两个 HTML 自述为“前端模拟版、数据仅存于当前浏览器”，但对外名称仍为“后台”，存在被误当生产管理端使用的风险。

---

## 6. 实测记录（可复现）

```bash
git clone --depth 1 https://github.com/sxna-web/XYmonihtml.git
node --test $(find . -name '*.test.mjs' -not -path './.git/*')
# → tests 301 / pass 287 / fail 14

node --test backend/worker/V2.5-DEV-B1-APP-IDENTITY-66/identity-binding-service.test.mjs
# → 23 pass / 0 fail

md5sum backend/worker/V2.5-DEV-B1-CORE-AUTH-4{8,9}/*
# → 两个目录的 worker-handler.integration.test.mjs 哈希相同，Worker.js 不同

wc -c docs/星跃管理平台V2.5_开发进度与测试验收记录.md
# → 500486

wc -c docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-12-01.md
# → 101226（972 行、110 个二级标题）

git ls-remote --heads origin
# → 含 3 个当日新建 AI 分支：ai-assist/worker-d1-launch-audit-20261201、
#   main-ai/vip-activation-fail-closed-20261201、main-ai/worker-migrate-fail-closed-20261201
```

**本次未验证（不构成结论）**：Android Gradle 构建、APK 签名与真机安装、Room instrumentation、真实 D1 schema 与 Worker 运行时、Cloudflare 部署状态、Staging 连通性。

---

## 7. 面向三 AI 并行作业的协作建议

1. **先立事实源**：`STATUS.md`（≤30 行），每批只改这一个文件；接手卡停止追加。这是冲突的主要来源，成本最低、收益最高。
2. **定所有权**：至少按 `backend/worker`、`app/versions`、`docs` 三分，写进 `CODEOWNERS`，并在 `STATUS.md` 标注“当前批次由谁执行、锁定哪些路径”。
3. **main 必须绿**：三方都需要可信信号；带红的主干会让所有“测试通过”的声明失去含义。
4. **文档瘦身模板**：会话记录压到 1 页（目标 / 改动文件 / 证据 / 风险 / 下一步 / 回滚），审计文档只在发现真实缺陷时写，不再“每批三份”。

## 8. 建议的两周行动顺序

| 顺序 | 动作 | 产出 |
|---|---|---|
| 1 | 修/隔离 14 个红测 + 全量测试门禁 | `main` 全绿，required check |
| 2 | 建 `STATUS.md` + CODEOWNERS，冻结接手卡追加 | 唯一事实源 |
| 3 | Worker 源码树收敛、ZIP 移出仓库 | 可 diff / bisect |
| 4 | `migrate` 路由降级为只读，DDL 走离线 runner | 生产结构不可被 token 改写 |
| 5 | 签名与 apksigner 门禁（需负责人先决定 keystore） | 可安装产物 |
| 6 | NOTICE + 修改声明 + 源码获取入口 | GPL 合规 |

---

## 9. 声明

本报告为独立审阅意见，不代表项目既有批次的验收结论。文中的“失败 / 冲突 / 过期”均为审阅时刻（2026-12-01 16:30）在 `main@d4b0265` 上的实测结果，若随后被修复，以新提交为准。本报告未附带任何敏感信息：不含密钥、卡密、真实订阅 URL、数据库凭证或设备标识。
