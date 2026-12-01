# 星跃后端 Cloudflare 真实部署 Runbook（候选，2026-12-01）

> 目标：把**候选 Worker + D1 schema** 部署成可用的真实后台，让新版 DEV-A2 APP 能端到端同步。
> 状态：**Runbook（未执行）**。真实 D1 迁移与 Worker 部署是生产边界动作，必须由负责人明确授权后执行。
> 依据：`STATUS.md` 生产边界、指导书 11/12/14 章、`APP-GROUP-SYNC-schema-manifest-v0.2.4.json`。

---

## 0. 事实核对（已做）

- 老 Worker（main `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`）只有
  `/api/app/groups`（旧）、`/api/app/nodes`、`/api/app/free`、`/api/app/redeem|resolve|links|version`。
  **没有** `groups/snapshot`、`groups/ack`、`free-grant`、`schema_version`。
- 候选 Worker（`feature/starjump-worker-dynamic-groups-ab` @ `7c98184`）包含全部新路由，`node --check` 通过。
- 候选 schema：`tools/database_migrations/candidate_migrations/`
  - `APP-GROUP-SYNC-001.sql`（5 语句）
  - `APP-GROUP-SYNC-002.sql`（34 语句，含 ACK/H2/H3 触发器）
  - `APP-CARD-GROUP-MAPPING-001.sql`、`APP-CARD-OWNER-TRANSFER-001.sql`（依赖真实 D1 已有 `app_cards` 等基表）
- 隔离 SQLite dry-run：001+002 可完整执行；CARD 迁移在空库报 `no such table: app_cards` → 必须在真实 schema 上执行。
- Worker 需要的绑定/密钥（代码中出现）：
  - D1 binding：`DB`
  - Secrets：`SESSION_PEPPER`、`APP_HMAC_SECRET`、`ADMIN_TOKEN`、`CONVERT_KEY`（如未使用可缺省，但部署前要确认）
  - Vars：`ADMIN_ORIGIN`、`DIAGNOSTICS`、`ALLOW_REGISTRATION`、`SESSION_TTL_HOURS`、
    `IMPERSONATION_TTL_MINUTES`、`CONVERT_MINUTE_LIMIT`、`CONVERT_HOURLY_LIMIT`、`CONVERT_HOST_ALLOWLIST`

## 1. 前置条件（缺一不可）

| # | 项 | 说明 |
|---|---|---|
| 1 | Cloudflare API Token | 权限：Workers Scripts:Edit、D1:Edit、Account Settings:Read。放在**环境变量 `CLOUDFLARE_API_TOKEN`** 或 `/root/.cloudflare/token`（仓库外），不要贴聊天/不要入 git |
| 2 | 现有 Worker 名称与路由 | 建议**更新同一个 Worker**，保留既有 secrets（`wrangler secret` 按 Worker 存储） |
| 3 | D1 数据库名/id | 用 `wrangler d1 list` 确认；迁移只对该库执行 |
| 4 | 备份 | 迁移前 `wrangler d1 export <DB> --remote --output backup.sql`，并记录时间/大小/SHA-256 |
| 5 | 目标环境 | staging 先行；生产另行 Go/No-Go |
| 6 | APP 签名包 | 现有签名 APK 是原始 6.00.50，不含 DEV-A2 overlay；需守门 AI 加“DEV-A2 构建+签名”job |

## 2. 执行顺序（staging）

```bash
# 0) 身份与资产
export CLOUDFLARE_API_TOKEN=...          # 环境变量，勿入仓库
wrangler whoami
wrangler d1 list
wrangler deployments list --name <WORKER_NAME>

# 1) 备份（必须成功才继续）
wrangler d1 export <DB_NAME> --remote --output /root/backup/starjump-d1-$(date +%Y%m%d-%H%M).sql
sha256sum /root/backup/starjump-d1-*.sql

# 2) 逐条迁移（每条单独执行并核对）
wrangler d1 execute <DB_NAME> --remote --file tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-001.sql
wrangler d1 execute <DB_NAME> --remote --file tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql
# CARD 迁移仅在确认基表存在（app_cards/app_members/...）后执行：
# wrangler d1 execute <DB_NAME> --remote --file tools/database_migrations/candidate_migrations/APP-CARD-GROUP-MAPPING-001.sql
# wrangler d1 execute <DB_NAME> --remote --file tools/database_migrations/candidate_migrations/APP-CARD-OWNER-TRANSFER-001.sql

# 3) 结构核验
wrangler d1 execute <DB_NAME> --remote --command "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'app_%' ORDER BY name;"
wrangler d1 execute <DB_NAME> --remote --command "PRAGMA foreign_key_check;"

# 4) 部署候选 Worker（目录用候选分支导出，勿用 main 的旧 Worker.js）
wrangler deploy --config <生成的 wrangler.toml>

# 5) 冒烟（新接口必须 200/401 而不是 404）
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<HOST>/api/app/groups/snapshot -H 'content-type: application/json' -d '{"schema_version":2,"device_id":"device_smoke_0001","tokens":[]}'
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<HOST>/api/app/free-grant -H 'content-type: application/json' -d '{"code":"TEST0001","device_id":"device_smoke_0001"}'
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<HOST>/api/app/groups/ack -H 'content-type: application/json' -d '{"schema_version":2,"device_id":"device_smoke_0001","tokens":[],"applied_generations":[],"acks":[]}'
```

## 3. 回滚

1. Worker：`wrangler rollback --name <WORKER_NAME>`（或重新部署上一版本）。
2. D1：迁移只新增表/索引/触发器，回滚 = 按反向顺序 `DROP TRIGGER/INDEX/TABLE`（脚本随迁移文件生成，执行前先备份）。
3. APP：保留旧版 APK 可回退；旧版 APP 与候选 Worker 的兼容性需确认（候选 Worker 对 `/api/app/nodes|free` 返回 410）。

## 4. 验收清单（staging）

- [ ] `/api/app/groups/snapshot` 返回 schema_version=2 且 `snapshot_complete=true`
- [ ] `/api/app/free-grant` 幂等（同设备重复领取 `already_granted=true`）
- [ ] `/api/app/groups/ack` 对未达 applied_generation 返回 409，对已应用返回 200
- [ ] D1 新表/索引/触发器存在，`PRAGMA foreign_key_check` 为空
- [ ] DEV-A2 签名 APK 安装后：激活 → 同步 → 分组命名 → 徽标 → 免费领取 → 24h 清理
- [ ] 旧 APP（6.00.50 原始包）行为记录：legacy 接口已 410（需产品确认是否接受）

## 5. 需要负责人提供/确认

1. `CLOUDFLARE_API_TOKEN`（放环境变量或 `/root/.cloudflare/token`）；
2. 现有 Worker 名称 + 自定义域名/路由；D1 数据库名；
3. 目标是 staging 还是直接生产；
4. 既有 secrets 是否沿用（`SESSION_PEPPER`/`APP_HMAC_SECRET`/`ADMIN_TOKEN`/`CONVERT_KEY`）；
5. 是否接受旧 APP 的 legacy 接口被 410（新版专用）。
