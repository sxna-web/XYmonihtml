# STATUS — 星跃 V2.5 当前事实源

> 唯一事实源。任何 AI 开始工作前读这一页；结束工作只改「当前」区。
> 最后更新：2026-12-01 16:55（守门 AI / dsh-phone）

## 当前阶段

DEV-A2 客户端同步闭环 + Worker 动态分组事件收尾；目标：今日产出可演示的**已签名** APK。

## 分支与 HEAD

| 分支 | HEAD | 状态 |
|---|---|---|
| `main` | 本次提交 | 已加入全量测试门禁（ratchet）、`ci/sign.gradle` |
| `feature/starjump-app-dev-a2-rebuild` | `dfa2926` | AI-B 在办：Room apply / H2 ACK / H3 cleanup 未实现 |
| `feature/starjump-worker-dynamic-groups-ab` | `7c98184` | AI-C 在办：per-node 事件收尾中 |
| `ci/signing-2026-12-01` | 待推 | 签名版构建工作流（等 `SIGNING_BUNDLE` secret） |

## 门禁状态

- 门禁脚本：`ci/test_gate.py`；ratchet 清单：`ci/known-red.json`；工作流：`.github/workflows/all-tests.yml`。
- 当前：18 个测试文件 / 301 项，**14 项已知红**（CORE-AUTH-48/49/50 快照漂移），已登记为受控失败；新增失败会直接拦下，修好后必须同步删除条目。
- 目标：本周内把 `known-red.json` 清空到 `{}`。

## 当前阻塞

1. **`SIGNING_BUNDLE` secret 未配置** —— keystore 已于 2026-12-01 16:40 在本机生成（PKCS12，别名 `starjump`，证书 SHA-256 以 `B7:45:D1:4D` 开头，有效期至 2056-11-23），已打包为单 secret 待填入 GitHub。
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
