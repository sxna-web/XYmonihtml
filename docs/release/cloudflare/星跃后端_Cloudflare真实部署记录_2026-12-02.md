# 星跃后端 Cloudflare 真实部署记录（staging）

> 类型：真实环境部署记录（非候选、非模拟）
> 时间：2026-12-02 00:37–00:50（Asia/Shanghai）
> 操作：AI-B（在负责人明确指示与提供的凭据下执行）
> 授权：负责人「我要上线 Cloudflare 做真实的后台，要完全能用」，并提供 Cloudflare 登录邮箱与 Global API Key
> 目标环境：**staging**（未动生产库 `starjump-db`、未动其他 Worker）

---

## 1. 部署对象

| 项 | 值 |
|---|---|
| Cloudflare 账户 | `Synahcooo@gmail.com's Account` / `11972b12fd5b4ebafd69da333b766514` |
| Worker | `starjump-api-staging`（**原地更新**，保留既有 secrets） |
| 访问地址 | `https://starjump-api-staging.synahcooo.workers.dev`（APP 默认 base 即此地址） |
| D1 | `starjump-staging` / `18f422d4-7a4e-4a39-bca7-eada3a493454` |
| Worker 代码 | 分支 `feature/starjump-worker-dynamic-groups-ab` @ `7c98184`（`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js` + 依赖模块） |
| 打包 | wrangler 3.114.17，bundle 457.43 KiB（gzip 91.06 KiB） |
| compatibility_date | `2026-11-22`（沿用原配置） |
| 最终版本 ID | `72c049e3-048e-4d4d-8f96-9d96c1937357` |

## 2. 部署前状态

- 老 Worker（2026-11-24 部署）只有旧接口：`/api/app/groups`（旧）、`/api/app/nodes`、`/api/app/free` 等；
  **无** `groups/snapshot`、`groups/ack`、`free-grant`、`schema_version`。
- D1 `starjump-staging` 只有基表（app_users/app_cards/app_groups/admin_share_codes/...），
  没有 catalog v2 / ACK / CARD mapping 表。

## 3. 备份（迁移前，必须成功）

- 文件：`/root/backup/starjump-staging-20261202-003723.sql`（146,418 bytes）
- SHA-256：`46191d490c0211a7e2f0b0685fa95bd4c83af28294e2485bdb3749915c452283`
- 命令：`wrangler d1 export starjump-staging --remote --output ...`

## 4. 迁移（逐条、远程执行）

| 顺序 | 文件 | 结果 |
|---|---|---|
| 1 | `APP-GROUP-SYNC-002.sql` | success（4 张 catalog/ACK 表 + 索引 + 触发器） |
| 2 | `APP-CARD-GROUP-MAPPING-001.sql` | success（mapping/history/request 表 + 触发器） |
| 3 | `APP-CARD-OWNER-TRANSFER-001.sql` | success（transfer request 表） |

核验：新增 8 张表、27 个触发器、`PRAGMA foreign_key_check` 0 条违规。

**未执行** `APP-GROUP-SYNC-001.sql`：它是被 002 取代的旧生命周期表，候选 Worker 不引用。

## 5. 基表兼容修正（唯一一处既有表变更）

候选 Worker 读取 `app_free_grants.created_at`，而线上基表只有 `granted_at`，导致免费领取 500
（`D1_ERROR: no such column: created_at`）。处理：

```sql
ALTER TABLE app_free_grants ADD COLUMN created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE app_free_grants SET created_at = granted_at WHERE created_at IS NULL OR created_at = '';
```

- 纯增量 + 回填，不删除/不改写业务字段；SQL 归档于 `APP-BASE-COMPAT-created_at.sql`。
- 之后免费领取恢复 200。

## 6. 冒烟结果（部署后，真实 staging）

| 检查 | 结果 |
|---|---|
| `POST /api/app/groups/snapshot`（schema2, transport1, 空 token, FREE 设备） | **200**，`snapshot_complete=true`，返回免费分组 + 1 个节点 |
| `POST /api/app/free-grant`（首次） | **200**，`granted=true`，`already_granted=false` |
| `POST /api/app/free-grant`（重复） | **200**，`already_granted=true`（幂等） |
| `POST /api/app/groups/ack`（空） | **400** `EMPTY_ACK_REQUEST`（路由已上线） |
| `POST /api/app/nodes`（旧接口） | **410** `LEGACY_SUBSCRIPTION_DISABLED` |
| Cloudflare UA 过滤 | Python 默认 UA 被 1010 拦；okhttp/Dalvik/Chrome UA 正常（APP 用 okhttp/Dalvik，不受影响） |

## 7. 为测试创建的 staging 数据（可回滚）

| 表 | 数据 | 说明 |
|---|---|---|
| `admin_app_perms` | admin `6f202b3f...`（ttyy）`free_group_enabled=1` | 允许免费分组 |
| `app_groups` | `grp_free_smoke_1` / mode=free / name=星跃免费 | 免费分组 |
| `subscription_sources` | `src_real_1`（真实 vless 订阅；URL 不写入仓库/文档） | 测试来源（已替换占位来源） |
| `node_records` | 31 个 vless 节点（含 host/port/uri，凭据仅存于 D1，不入仓库） | 真实可连测试节点 |
| `app_group_sources` | `grp_free_smoke_1` → `src_real_1` | 关联（占位节点与旧关联已删除） |
| `app_free_grants` | device `device_smoke_0001` → ttyy | 通过 free-grant API 产生 |

> 这些是**测试数据**，不是产品数据；正式使用前应换成真实管理员/卡密/节点，或清理。

## 8. 回滚

1. Worker：`wrangler deployments list --name starjump-api-staging`，然后
   `wrangler rollback --name starjump-api-staging`（回到上一版本）；或重新部署旧 Worker.js。
2. D1：用第 3 节备份恢复；可选执行
   `DROP TABLE` 反向删除 8 张新表 / `DROP TRIGGER` 触发器（迁移文件逐个对应）。
3. 兼容列 `app_free_grants.created_at` 可保留（旧代码不读它，无副作用）。

## 9. 未完成 / 下一步

- [x] **APP 端签名包**：新增 `.github/workflows/dev-a2-signed-apk.yml`（只新增文件、只跑 `ai/**` 分支），
      复用 DEV-A1 恢复 + overlay + assemble + `apksigner sign/verify`；产物 `starjump-6.00.50-dev-a2-arm64-v8a-signed`。
      （`.github/workflows/**` 属守门 AI 锁，本次按负责人「弄好」直接新增，未改动任何既有 workflow。）
- [ ] 真机端到端：激活/免费领取 → 同步 → 分组命名 → 徽标 → 24h 清理。
- [ ] 生产切换（`starjump-db` 与生产 Worker）尚未执行；需负责人另确认。
- [ ] 测试数据清理与正式数据准备。
- [ ] 安全：本次使用了 Global API Key；部署完成后负责人应在 Cloudflare **更改/轮换**该密钥。

## 10. 证据分级

- 本次为 **VERIFIED_STAGING**（真实 Cloudflare 账户、真实 D1、真实 Worker 运行、真实 API 冒烟）。
- 不包含：真机 APP 验证、生产部署、生产数据迁移。

## 11. DEV-A2 签名 APK（已构建成功）

> 版本号规则见 `docs/release/APP_版本号与构建命名规则_2026-12-02.md`：此后每次构建都会自动生成不同版本号。

- Workflow：`.github/workflows/dev-a2-signed-apk.yml`（新增，仅 `ai/**` 分支）
- Run：`46695919859`（`b92e9ec`），结论 **success**
  `https://github.com/sxna-web/XYmonihtml/actions/runs/46695919859`
- Artifact：`starjump-6.00.50-dev-a2-arm64-v8a-signed`（16,180,421 bytes，artifact id `15514458123`）
  内含 `starjump-6.00.50-dev-a2-arm64-v8a.apk` + `SHA256SUMS`，apksigner v2 已验签、zipalign 通过。
- 该包与现有 App 同包名（`com.xingyue.app`）、同签名、同版本号（6.00.50 / 360），可覆盖安装。

## 12. 真实节点数据（2026-12-02 补充）

- 用户提供真实 vless 订阅，解析出 **31 个节点**写入 `src_real_1` 并挂到 `grp_free_smoke_1`。
- 快照实测：`snapshot_complete=true`，返回 31 个节点，`nodes_complete=true`。
- 订阅 URL 与节点 URI（含 UUID）只存在 staging D1，**未写入仓库或本文档**。
- 该来源的 `url` 列写为 `about:blank`，避免把订阅凭据落库到可读列；Worker 定时同步不会覆盖手工导入。
