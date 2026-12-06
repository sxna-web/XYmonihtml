# 2026-12-06｜恢复「绑定身份 + 一个免费分组」

- 分支 `ai/room-apply`；Worker `c1102b37`；Pages `e9ec5777`

## 背景

「我的用户」替代旧的 APP 授权页后，免费分组与管理员 ID 展示入口丢失。免费分组用于：星跃 APP 免费用户在「绑定身份」里输入管理员 ID，即可获得该管理员设置的免费分组。

## 接口

- `GET /api/user/free-group`：返回管理员 ID、是否启用、当前免费分组（名称/节点来源）。
- `POST /api/user/free-group {group_id}`：把某个星跃分组设为免费分组（每位管理员只能一个），并开启 `admin_app_perms.free_group_enabled`。
- `DELETE /api/user/free-group`：停用（分组 enabled=0，权限关闭）。

## 界面

「我的用户」页顶部新增「绑定身份与免费分组」卡片：
- 展示/复制管理员 ID；
- 下拉选择星跃分组作为免费分组，保存或停用；
- 说明免费用户在 APP 绑定该 ID 后可获取此分组。

## 验证

- Worker 部署成功；页面确认卡片与接口存在。
- 未验证（需登录 + APP）：保存免费分组、APP 绑定身份后的分组可见性。
