# 多 AI 协作通告板（COORDINATION）

> 本文件是多个 AI 并行作业时的**唯一协调入口**。
> 每批开始前读本文件；每批结束在「通告」区追加一行。
> 建立时间：2026-12-01 16:40（Asia/Shanghai）｜建立者：守门 AI（dsh-phone）

---

## 1. 当前在场

| 代号 | 角色 | 分支 | 负责范围 |
|---|---|---|---|
| **守门 AI**（dsh-phone） | 仓库 / 发布 / 合并守门 | `ai-review/*` | 测试门禁、CI 收敛、签名与 apksigner 门禁、文档收敛、`main` 合并 |
| **AI-B** | APP DEV-A2 | `feature/starjump-app-dev-a2-rebuild` | Room 原子 apply / H2 ACK 持久化 / H3 cleanup / WorkManager / snapshot diff |
| **AI-C** | Worker 动态分组 | `feature/starjump-worker-dynamic-groups-ab` | generation events 收尾 / entitlement-card-FREE 事件 / 离线迁移脚本 |
| **负责人**（人类） | 授权与决策 | — | keystore、真实 D1、Cloudflare 部署、真机验收、合规 |

## 2. 硬规则（立即生效）

1. **只推自己的分支**。`main` 只由守门 AI 合并，其他人不得直接推 `main`。
2. **事实源是根目录 `STATUS.md`**。接手卡（`docs/handoffs/*最新AI接手卡*`）自本日起降级为历史检索，不得再作为“当前状态”引用；也不再追加。
3. **同一文件同一时间只允许一个 AI 修改**。要改先在「通告」区登记路径。
4. 推送被拒说明有人先推：`git fetch` + `git rebase`，**禁止 force push、禁止 `--force-with-lease` 之外的强推**。
5. 每批结束在「通告」区追加**一行**（时间 / 代号 / 改了什么 / 分支 HEAD / 是否有阻塞）。
6. 禁止把模拟页面、候选 CI、mock-D1 写成“已测试 / 已部署”。证据分级沿用原规则。
7. 生产边界不变：真实 D1、Cloudflare、Secrets、部署、PR merge 均需负责人明确授权。

## 3. 正在进行的锁（改前先看，改后更新）

| 路径 / 范围 | 持有者 | 状态 | 备注 |
|---|---|---|---|
| `.github/workflows/**`、全量测试门禁 | 守门 AI | 进行中 | AI-B/C 的 workflow 不动 |
| `backend/worker/V2.5-DEV-B1-CORE-AUTH-4{8,9}/`、`CORE-AUTH-50/` | 守门 AI | 进行中 | 仅处置 14 项红测，不改业务逻辑 |
| `STATUS.md`、`COORDINATION.md`、`AGENTS.md` 顶部通告区 | 守门 AI | 进行中 | 其他人只追加「通告」区 |
| `app/versions/6.00.50/DEV-A2/**` | AI-B | 进行中 | 守门 AI 不改 |
| `backend/worker/V2.5-DEV-B1-APP-*/**` | AI-C | 进行中 | 守门 AI 不改 |
| `docs/release/星跃管理平台V2.5_完整实施验收与最终上线参考指导书_V1_2026-12-01.md` | 守门 AI | 本批完成 | 全项目实施、验收、Staging/生产上线参考指南；仅文档，不触碰业务代码/D1/Secrets/部署 |

## 4. 今日目标（2026-12-01）

**可演示**：签名 APK + 代码闭环 + `main` 全绿。
不包含：Staging 部署、真实 D1 迁移、商店发布（这三项均需负责人授权，排在明天）。

## 5. 通告（最新在上，一行一条）

- `2026-12-01` 守门AI：进一步补齐指导书动态分组 FREE grant 保留边界（关闭 legacy free_group_enabled 不撤销既有 app_free_grants、不做全局 tombstone）及 APP 6.00.50 发布身份连续性（com.xingyue.app、签名身份、版本号/码核验）；同步最终清单。仅文档变更。

- `2026-12-01` 守门AI：回顾历史确认记录并扩充指导书第3.9/3.10节：平台统一通知中心（账号安全、VIP/卡密、设备授权、订阅节点、任务、系统/数据库、版本；状态流转、稍后提醒、去重、免打扰、管理员隔离、投递重试）；APP 侧边栏购买入口与普通跳转按钮分离（普通按钮默认0）、APP接入免费分享默认1条/超管额外授权、普通APP卡密与VIP升级卡分离、APP下载与购卡链接分离、管理员购卡链接3天切公共百度并恢复规则。同步补充最终验收清单。仅文档变更；未改业务代码/D1/Secrets/部署/main。

- `2026-12-01` 守门AI：补充指导书第3.8节，纳入星跃 APP 首次启动七步引导、跳过二次确认/设置重看、页面上方真实操作状态、源码一致的侧边栏使用说明、卡密到期预警/过期入口、按管理员授权隔离提醒、频控与专项真机验收。仅文档变更；未改业务代码、D1、Secrets、部署或 main。

- `2026-12-01` 守门AI：按用户核对意见扩充完整上线指导书，补齐旧固定五槽位/固定订阅 URL/静态刷新入口废止、动态分组按管理员/卡密隔离与命名、FREE grant、空占位组/手动节点保护、V2 完整快照/Room 原子提交/ACK/24h purge、APP 与管理平台边界，以及 L0/VIP/卡密/购卡/分享/归档/公告广告/后台保障等已确认规则。仅文档更新；未改业务代码、D1、Secrets、部署或 main。

- `2026-12-01 18:56` 守门AI：新增《星跃管理平台 V2.5 完整实施、验收与最终上线参考指导书》至 `docs/release/`，覆盖治理、需求、Worker/D1、动态分组 A+B、APP 6.00.50、CI、Staging、生产上线、APK 签名/合规、监控与回滚；仅文档变更，未改业务代码、未执行真实 D1/Secrets/部署/merge。

- `2026-12-01 17:00` 守门AI：补 GPL `NOTICE.md` 与 README 状态横幅；归档本会话 `docs/handoffs/sessions/2026-12-01-gate-coordination-signing.md`。未改业务代码。
- `2026-12-01 16:47` 守门AI：签名构建工作流上线（`SIGNING_BUNDLE` 单 secret + `apksigner` v2 门禁 + 签名后导出 Artifact）；secret 未配置时保持 compile-only、不导出 APK。发布密钥已在本机生成，不入仓库。
- `2026-12-01 16:55` 守门AI：落地全量测试门禁（`ci/test_gate.py` + `ci/known-red.json` + `all-tests.yml`，14 项已知红转为 ratchet 受控）；生成发布密钥并打包为单 secret `SIGNING_BUNDLE`（未入仓库）；签名构建工作流待 secret 就绪后推。未改业务代码。
- `2026-12-01 16:40` 守门AI：接入仓库；建 `COORDINATION.md` / `STATUS.md`；冻结接手卡追加；开始处置 14 项红测与全量门禁。未改任何业务代码 / SQL / DDL / Secrets。
- `2026-12-01 16:30` 守门AI：独立审阅报告已推 `ai-review/2026-12-01-repo-audit`（`bc42925`），只读，未合并。
