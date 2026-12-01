# 独立审阅会话记录｜2026-12-01｜仓库形态与测试门禁审阅

> 类型：独立第三方审阅（非项目既有批次执行者）
> 日期：2026-12-01（Asia/Shanghai）
> 基线：`main` @ `d4b026575501e3de12bc2b56e235dda713875001`
> 分支：`ai-review/2026-12-01-repo-audit`（由本会话创建，未合并）
> 归属：本记录仅归档本次只读审阅结论，**不代表**任何批次验收

---

## 1. 会话目标

用户要求“先审阅这个项目”。本次为只读审阅：不改业务代码、不改 SQL/DDL、不连真实 D1 / Cloudflare / Staging / 生产、不读 Secrets、不合并候选分支。

## 2. 用户新增/确认的要求

1. 审阅 `sxna-web/XYmonihtml` 仓库。
2. 用户说明“另外两个 AI 正在进行中”，要求审阅不得干扰在办批次。
3. 用户要求由本 AI 代为提交（提供了仓库 Deploy key `dsh-phone`，仅该仓库、仅写入）。

## 3. 实际执行

### 已执行（成功）

| 动作 | 路径 / 命令 | 结果 |
|---|---|---|
| 克隆基线 | `git clone --depth 1` | `main@d4b0265` |
| 全量测试 | `node --test $(find . -name '*.test.mjs')` | 301 项，287 通过，**14 失败** |
| 逐目录测试 | 15 个 worker 目录 | AUTH-48/49 各 5 失败，AUTH-50 4 失败，其余全绿 |
| 快照一致性 | `md5sum backend/worker/V2.5-DEV-B1-CORE-AUTH-4{8,9}/*` | 两目录测试文件哈希相同、`Worker.js` 不同 |
| 跨目录引用 | `grep -n 'import worker' CORE-AUTH-50/*.test.mjs` | 第 3 行 import `../V2.5-DEV-B1-CORE-AUTH-49/Worker.js` |
| 安全实现抽查 | `backend/worker/V2.5-DEV-B1-APP-IDENTITY-66/identity-token.mjs` | HMAC-SHA256、TTL≤23h、设备绑定、fail-closed，符合预期 |
| 安全边界核对 | `原始StarJump_V1点0_…/Worker.js` | 第 4103 行 migrate 路由、第 5510 行 `ADMIN_TOKEN` 兜底分支 |
| 文档度量 | `wc -c docs/…总进度`、`wc -c docs/handoffs/…2026-12-01.md` | 500,486 B / 3,826 行；101,226 B / 972 行 / 110 个二级标题 |
| 分支核对 | `git ls-remote --heads origin` | APP `dfa2926`、Worker `7c98184`；当天新增 3 个 AI 分支 |

### 新增文件（本分支）

- `docs/audits/StarJump_V2.5_仓库独立审阅报告_2026-12-01.md`（审阅结论，含 P0/P1/P2 与建议）
- `docs/handoffs/sessions/2026-12-01-independent-repo-review.md`（本记录）

### 明确未执行

- 未修改任何业务源码、SQL、DDL、Worker、APP 源码、CI 配置；
- 未连接真实 D1、Cloudflare、Staging、生产；
- 未读取 Secrets / bindings；
- 未合并或 cherry-pick `feature/starjump-*` 候选分支；
- 未生成、修改或提交任何 keystore / 签名材料；
- 未更新 `docs/星跃管理平台V2.5_开发进度与测试验收记录.md` 与最新 AI 接手卡（原因见第 6 节）。

## 4. 测试与证据

```
runs-on: 本地 Android proot / Ubuntu 24.04 / Node v24.22.1
command: node --test <18 个 *.test.mjs>
result:  tests 301 / pass 287 / fail 14 / cancelled 0 / skipped 0
```

失败测试名（14 项）：

- `Worker handler allows active trial group creation`（403 !== 201）
- `Worker handler rejects cross-owner group update before business write`
- `Worker handler rejects cross-owner source association before business write`
- `Worker handler associates only through group-owner and source-owner SQL predicates`
- `Worker handler associates APP member only through group-owner SQL predicate`
- 上述前 5 项在 AUTH-49 重复出现（同一测试文件被回灌）
- `Worker handler allows active trial group creation`（AUTH-50 视角）
- `active trial can create APP link`
- `active trial can generate APP cards through D1 batch`
- `active trial can soft-disable an owned APP card`
- `cross-owner APP card disable is rejected by owner lookup`（403 !== 404）

判定：**失败源于候选快照目录互相覆盖与测试回灌，不是已确认的业务回归**；但 `main` 带红是客观事实，且无全仓门禁拦截。

## 5. 关键结论与理由

1. 主要风险是**仓库形态与流程开销**，不是功能实现质量：代码与安全实现中上，交付链路卡在 P0-1..P0-4。
2. 反对继续追加接手卡：101KB / 110 标题 / 27 处“唯一首要任务”，已无法作为事实源（P0-2）。
3. 反对在 review 分支修改总进度与接手卡：这两个文件正是另外两个在办批次会追加的文件，从审阅分支改动只会制造无价值冲突；应在建立 `STATUS.md` 后统一收敛。
4. `ADMIN_TOKEN` DDL 通道（P0-4）与 Batch77 default-deny 边界冲突，属需要负责人决策的安全项，未擅自改动。

## 6. 未完成 / 待确认

- [ ] 14 项红测处置（修复 / 隔离 / 标记 deprecated）——需与在办批次协调，避免同时改 AUTH-4x 目录。
- [ ] 全量测试门禁 workflow（`ci/all-tests.yml`）——建议由单一负责人实施。
- [ ] `STATUS.md` + `CODEOWNERS`——需用户确认目录所有权划分。
- [ ] migrate 路由降级为只读——涉及线上行为，需单独授权。
- [ ] 签名与 apksigner 门禁——需用户先决定 keystore（沿用旧钥或新生成）。

## 7. 回滚

本分支仅新增两个文档文件，无代码影响。回滚方式：删除分支 `ai-review/2026-12-01-repo-audit`，或在合并前 `git revert` 对应 commit。不涉及数据、部署、Secrets。

## 8. 状态标记（逐项）

| 项 | 状态 |
|---|---|
| 数据库 D1 | 未连接 / 未读写 / 未执行 DDL-DML |
| Worker | 未修改 / 未部署 |
| APP 源码 | 未修改 / 未构建 / 未签名 |
| CI 配置 | 未修改 |
| 文档 | 新增 2 个文件（本分支） |
| 分支 | 新建 `ai-review/2026-12-01-repo-audit`，未合并 main |
| Secrets | 未读取；仅使用用户授权的仓库 Deploy key 推送 |

## 9. 下一会话第一优先任务

若继续推进：先与用户确认 P0 范围，再在**独立分支**上做“红测隔离 + 全量测试门禁 + `STATUS.md`”三件套；不要触碰 AUTH-4x 快照目录以外的在办文件。
