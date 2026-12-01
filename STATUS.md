# STATUS — 星跃 V2.5 当前事实源

> 唯一事实源。任何 AI 开始工作前读这一页；结束工作只改这一页的「当前」区。
> 最后更新：2026-12-01 16:42（守门 AI / dsh-phone）

## 当前阶段

DEV-A2 客户端同步闭环 + Worker 动态分组事件收尾；目标：今日产出可演示的签名 APK。

## 分支与 HEAD

| 分支 | HEAD | 状态 |
|---|---|---|
| `main` | `d4b0265` | 基线；**14 项测试红**（CORE-AUTH-48/49/50），修复中 |
| `feature/starjump-app-dev-a2-rebuild` | `dfa2926` | AI-B 在办：Room apply / H2 ACK / H3 cleanup 未实现 |
| `feature/starjump-worker-dynamic-groups-ab` | `7c98184` | AI-C 在办：per-node 事件收尾中 |
| `ai-review/2026-12-01-repo-audit` | `bc42925` | 独立审阅报告，只读，待合并 |

## 当前阻塞（按优先级）

1. **签名 keystore 未决** —— 不决定就没有可安装 APK；需负责人拍板沿用旧钥或新生成。
2. **main 带红 14 项** —— 守门 AI 处理中。
3. **真实 D1 迁移未授权** —— 仅可做隔离 SQLite dry-run。
4. **Staging / 生产部署未授权**。

## 下一步（按顺序）

1. 守门 AI：红测隔离 + 全量测试门禁 + `CODEOWNERS`。
2. 负责人：定 keystore → 守门 AI 配 Secrets / Gradle 签名 / apksigner 门禁。
3. AI-B：Room 原子 apply → H2 ACK → H3 cleanup。
4. AI-C：generation events 收尾 → 离线迁移脚本（隔离环境）。
5. 负责人：真机安装验收。

## 证据分级（不得混用）

`CANDIDATE`（候选代码）→ `TESTED_PASS`（有可复现测试）→ `VERIFIED_STAGING` → `DEPLOYED`。当前真实 D1 / Worker 部署 / 真机：**均未验证**。

## 维护规则

- 只改「当前阶段 / 分支与 HEAD / 阻塞 / 下一步」四节；
- 每批更新时同步在 `COORDINATION.md` 通告区留一行；
- 旧状态不保留在本文件（历史在 `docs/handoffs/sessions/`）。
