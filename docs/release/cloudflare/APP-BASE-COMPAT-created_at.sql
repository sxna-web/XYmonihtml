-- 兼容修正（仅用于 starjump-staging，已执行于 2026-12-02）
-- 背景：候选 Worker 读取 app_free_grants.created_at，但线上基表只有 granted_at。
-- 该列只做增量补充并回填；不删除/不改写既有行。
ALTER TABLE app_free_grants ADD COLUMN created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE app_free_grants SET created_at = granted_at WHERE created_at IS NULL OR created_at = '';
