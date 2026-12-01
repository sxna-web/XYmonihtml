# STATUS — 星跃 V2.5 当前事实源

> 唯一事实源。任何 AI 开始工作前读这一页；结束工作只改「当前」区。
> 最后更新：2026-12-01 19:55（守门 AI / dsh-phone）

## 当前阶段

DEV-A2 客户端同步闭环 + Worker 动态分组事件收尾；目标：今日产出可演示的**已签名** APK。

## 分支与 HEAD

| 分支 | HEAD | 状态 |
|---|---|---|
| `main` | `eb1c319` | 全量门禁 + 签名构建 + 三条状态分支；构建 passing |
| `ai/room-apply` | `39e11aa` | 我的 DEV-A2 写入链路（applier + 本地 Room 存储），JVM 门禁 success |
| `feature/starjump-app-dev-a2-rebuild` | `dfa2926` | AI-B 原分支；Room apply 已由 `ai/room-apply` 补上 |
| `feature/starjump-worker-dynamic-groups-ab` | `7c98184` | AI-C 在办：per-node 事件收尾中 |

`ci/sign.gradle` 已删除（改为 apksigner 直接签名）；旧表里“等 SIGNING_BUNDLE”的记录已过期。

## 门禁状态

- **CI 已转绿**：`All tests gate` 在 `0de30ec` 上 `GATE PASSED`（18 文件；AUTH-48 在 CI 上 0 失败，本机 Node 24 上 2 失败，已降级为 warning）。
- **签名构建成功**：`8b85b1b` 上 `build=success`、`sign=success`；APK 以 apksigner 签名并通过 v2 验签。
- CI 结论写进 `ci-status` 分支：`status/all-tests-latest.txt`、`status/build-latest.txt`——不需要读 Actions 日志。
- 门禁脚本：`ci/test_gate.py`；ratchet 清单：`ci/known-red.json`；工作流：`.github/workflows/all-tests.yml`。
- 当前：18 个测试文件 / 301 项，**2 项已知红**（仅 CORE-AUTH-48，因其测试文件是 AUTH-49 的副本，2 项断言 49 才有的行为）。原先的 14 项是测试夹具写死 2026-11 日期、被真实时钟判为过期的“时间炸弹”，已改为相对时间。
- 目标：AI-C 确认 AUTH-48 快照去留后，把 `known-red.json` 清空到 `{}`。

## 当前阻塞

0. **DEV-A2 同步写链路已打通**：`StarJumpCatalogApplier`（映射表增量）+ `StarJumpLocalRoomStores`（本地分组/节点）均在 CI JVM 门禁上编译通过、单测全绿（`39e11aa`）。
1. **签名 APK 已有可用版本**：`8b85b1b` 的运行中 `build` 与 `sign` 均成功，Artifact 名 `starjump-6.00.50-arm64-v8a-signed`。之后的两次重跑 `sign` 失败且日志未能取回（状态分支并发推送冲突），**尚未定位**。
2. **`ai/room-apply` 的 JVM 门禁**：`5f05bb7` 上 1 个自测失败（`retainedExistingRowsAreNotDeletedOrRewritten`，断言写错），已在 `92e8f1f` 修正，待验证。
3. **`ci-status` 分支并发写冲突**：多个作业同时推同一分支，导致状态/日志丢失；下一步改为每类状态一个分支。
2. 真实 D1 迁移未授权 —— 仅可做隔离 SQLite dry-run。
3. Staging / 生产部署未授权。

## 下一步（按顺序）

1. 负责人（或守门 AI 代操作）：Settings → Secrets → 新增 `SIGNING_BUNDLE`。
2. 守门 AI：推签名工作流 → 触发构建 → 校验 `apksigner` v2 + SHA-256 → 导出 Artifact。
3. 负责人：真机安装验收。
4. AI-B：Room 原子 apply → H2 ACK → H3 cleanup。
5. AI-C：generation events 收尾 → 离线迁移脚本（隔离环境）。

## 证据分级（不得混用）

`CANDIDATE`（候选代码）→ `TESTED_PASS`（有可复现测试）→ `VERIFIED_STAGING` → `DEPLOYED`。
当前真实 D1 / Worker 部署 / 真机：**均未验证**。

## 维护规则

- 只改「当前阶段 / 分支与 HEAD / 门禁状态 / 阻塞 / 下一步」；
- 每批更新时同步在 `COORDINATION.md` 通告区留一行；
- 旧状态不保留在本文件（历史在 `docs/handoffs/sessions/`）。
