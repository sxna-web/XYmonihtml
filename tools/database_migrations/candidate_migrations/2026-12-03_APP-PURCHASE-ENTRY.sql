-- ============================================================================
-- StarJump 购卡入口 — 候选迁移（CANDIDATE ONLY，2026-12-03）
-- 对应文档：docs/backend/StarJump_购卡入口_Worker接口与候选DDL_2026-12-03.md
-- ----------------------------------------------------------------------------
-- 警告：本文件仅用于隔离 SQLite / Miniflare 等临时环境验证，
--       禁止直接对 staging / 生产 D1 执行；也不属于 tools/database_migrations/migrations/
--       的正式迁移序列（那里由本地 runner 扫描，且 runner 只支持临时 SQLite）。
--       真实 D1 迁移必须另行审批，先做 schema 备份 / 导出并逐条比对；
--       执行前请确认现有 app_settings 结构与下面一致（key/value/updated_at）。
-- ============================================================================

-- 每个管理员一个购卡入口；App 公开接口按 admin_user_id 主键点查。
CREATE TABLE IF NOT EXISTS app_purchase_entries (
    admin_user_id TEXT PRIMARY KEY,
    url           TEXT NOT NULL CHECK (length(url) <= 500 AND (url LIKE 'http://%' OR url LIKE 'https://%')),
    enabled       INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    updated_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by    TEXT
);

-- 无需额外索引：
--   * App 读路径按 admin_user_id 主键点查；
--   * 超管列表按 app_users 主键 LEFT JOIN 本表，同样命中主键。
-- 若未来新增“按启用状态筛选/排序”的查询，再评估 ix_app_purchase_entries_enabled。

-- 键值设置表（线上已存在同结构表；这里 IF NOT EXISTS 保证隔离环境可独立创建）。
CREATE TABLE IF NOT EXISTS app_settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 默认公共购卡链接：已存在配置时保留原值（ON CONFLICT DO NOTHING），不覆盖超管设置。
INSERT INTO app_settings(key, value, updated_at)
VALUES ('public_purchase_url', 'https://www.baidu.com/', CURRENT_TIMESTAMP)
ON CONFLICT(key) DO NOTHING;
