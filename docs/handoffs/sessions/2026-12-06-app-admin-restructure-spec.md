# 2026-12-06｜「星跃 APP 管理」重构规格（待确认）

- 背景：用户反馈后台名称太多、APP 分组/卡密/用户/授权职责混乱；要求把后台分成「对接 APP」和「不对接 APP」两大类。
- 状态：**仅规格，未实施**；实施需要 Cloudflare 授权（建表 + 部署）。

## 1. 目标模型（一套分组）

```
订阅源 ──同步──▶ 节点 ──全量──▶ 默认分组（虚拟、不可分享）
                                   │ 按批次/名称/标签筛选复制
                                   ▼
                              星跃分组（可多个、可分享）
                                   │ 卡密生成时多选
                                   ▼
                            卡密（同批次 batch_id）
                                   │ 用户激活
                                   ▼
                      授权（设备 × 卡密 × 分组 × 到期）
                                   │
                                   ▼
                         APP 显示 星跃1..n（分组数=卡密关联分组数）
```

- 节点来源：默认分组（全部节点）。
- 星跃分组 = `admin_node_groups`（已存在），成员 = `admin_node_group_items`。
- 卡密 ↔ 分组：新表 `app_card_groups(card_id, group_id, created_at)`。
- 卡密批次：`app_cards.batch_id`（同一次批量生成同一个值）。

## 2. 页面结构

**星跃 APP**（只放 APP 相关）
1. 星跃分组：列表、新建、从默认分组按批次/名称/标签筛选复制、删除节点、复制到其它分组
2. 卡密：批量生成（张数/天数/选分组/批次备注）→ 列表显示批次、分组、状态 → 详情显示分组与设备
3. 授权设备：原「APP 用户」+「设备」合并，只读（设备、所属用户、卡密、分组、到期）
4. APP 下载

**转换与订阅**（不对接 APP）
- 订阅源、节点、转换、转换分组与分享、批次

**账号 / 系统**：账号升级中心（已做）、管理员、日志、设置；超管工具只在超管会话显示。

## 3. 接口改动

| 接口 | 改动 |
|---|---|
| `POST /api/user/app-cards` | 接收 `group_ids[]`、`batch_id`（服务端生成）；写 `app_card_groups` |
| `GET /api/user/app-cards` | 返回 `batch_id`、`groups[]`（名称/节点数） |
| `GET /api/user/app-cards/:id` | 详情带分组与已激活设备 |
| `GET /api/app/groups/snapshot` | 按「设备授权 → 卡密 → 分组 → 节点」生成目录；分组名用星跃N |
| 新 `GET /api/user/authorized-devices` | 设备维度只读列表（原 users+devices 合并） |

## 4. DDL

```sql
ALTER TABLE app_cards ADD COLUMN batch_id TEXT;
CREATE TABLE IF NOT EXISTS app_card_groups (
  card_id TEXT NOT NULL, group_id TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(card_id, group_id));
CREATE INDEX IF NOT EXISTS index_app_card_groups_group ON app_card_groups(group_id);
```

## 5. 兼容

- 旧卡密没有 `app_card_groups` 记录：目录下发时按现有逻辑（旧 app_groups）兜底，或标记「未分组」。
- 旧 `app_groups`/`app_group_sources` 表保留不删，界面隐藏。

## 6. 验收

1. 建 5 个星跃分组，卡密 1–10 关联 1、2 组；卡密 11–110 关联 3、4、5 组。
2. APP 激活卡密后只看到对应分组（星跃1、星跃2），节点与分组节点一致。
3. 卡密详情显示批次、分组、设备。
4. 同批次卡密标识一致。
