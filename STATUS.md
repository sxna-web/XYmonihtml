# STATUS — 星跃 V2.5 当前事实源

> 唯一事实源。任何 AI 开始工作前读这一页；结束工作只改「当前」区。
> 最后更新：2026-12-01 16:50（守门 AI / 本会话；仅候选分支）

## 当前阶段

DEV-A2 客户端同步闭环 + Worker 动态分组事件收尾；目标：今日产出可演示的**已签名** APK。

## 分支与 HEAD

| 分支 | HEAD | 状态 |
|---|---|---|
| `main` | `58d5f24` | 最新远端基线；含 NOTICE/README 更新及 AUTH-48/49/50 测试修订，本分支未合并 |
| `feature/starjump-app-dev-a2-rebuild` | `dfa2926` | AI-B 在办：Room apply / H2 ACK / H3 cleanup 未实现 |
| `feature/starjump-worker-dynamic-groups-ab` | `7c98184` | AI-C 在办：per-node 事件收尾中 |
| `ci/signing-2026-12-01` | 待推 | 签名版构建工作流（等 `SIGNING_BUNDLE` secret） |
| `ai-review/2026-12-01-coordination-sync` | `7290381` | 本批候选分支；已准备同步 main `58d5f24` 并清理 AUTH-48 两条过期 ratchet；待整合 CI |

## 门禁状态

- 门禁脚本：`ci/test_gate.py`；ratchet 清单：`ci/known-red.json`；工作流：`.github/workflows/all-tests.yml`。
- 当前：main 最新 Run `46610362900` 在 18 个 `*.test.mjs` 文件中报告 0 failing files/0 failures，但因 AUTH-48 ratchet 留有 2 条已解决记录而门禁失败。本分支将按该实测结果清空过期记录并在最新 main 基线上重跑；此前整合 HEAD `dc6430bb95be59dcf7030b0cb451fd0b2f929074` 的 Run `46610592857` 曾通过，但不替代最新基线验证。
- 候选分支已新增根目录 `CODEOWNERS`，默认 owner 为 `@sxna-web`。这只声明代码所有者；rulesets 列表为空，分支保护 API 返回 403（权限不足），故尚不能声称已强制要求审批。签名构建 workflow 已进入 main；`SIGNING_BUNDLE` 状态未能读取，最近 STATUS 记录为未配置，缺少该 secret 时 workflow 仅 compile-only、不导出 APK。

## 当前阻塞

1. **`SIGNING_BUNDLE` secret 未配置** —— keystore 已于 2026-12-01 16:40 在本机生成（PKCS12，别名 `starjump`，证书 SHA-256 以 `B7:45:D1:4D` 开头，有效期至 2056-11-23），已打包为单 secret 待填入 GitHub。
2. 真实 D1 迁移未授权 —— 仅可做隔离 SQLite dry-run。
3. Staging / 生产部署未授权。

## 下一步（按顺序）

1. 负责人配置 `SIGNING_BUNDLE`（私钥不入仓库；当前连接无法代读/验证 Secret）。
2. 守门 AI：在 main 最新签名 workflow 上触发构建 → 校验 `apksigner` v2 + SHA-256 → 导出 Artifact；缺 Secret 时不得分发 unsigned APK。
3. 负责人：真机安装验收。
4. 守门 AI：取得有权限的分支保护配置读取/设置结果；确认 CODEOWNERS 审批规则是否实际生效。
5. AI-B：Room 原子 apply → H2 ACK → H3 cleanup。
6. AI-C：generation events 收尾 → 离线迁移脚本（隔离环境）。

## 证据分级（不得混用）

`CANDIDATE`（候选代码）→ `TESTED_PASS`（有可复现测试）→ `VERIFIED_STAGING` → `DEPLOYED`。
当前真实 D1 / Worker 部署 / 真机：**均未验证**。

## 维护规则

- 只改「当前阶段 / 分支与 HEAD / 门禁状态 / 阻塞 / 下一步」；
- 每批更新时同步在 `COORDINATION.md` 通告区留一行；
- 旧状态不保留在本文件（历史在 `docs/handoffs/sessions/`）。
