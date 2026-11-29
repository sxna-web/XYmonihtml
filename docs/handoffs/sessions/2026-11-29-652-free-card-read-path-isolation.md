# 2026-11-29｜APP FREE/CARD 读取隔离与卡密状态复核

- 项目：星跃管理平台 V2.5 / StarJump APP 6.00.50 Dynamic Groups A+B
- 本批主题：VIP 管理员卡密动态分组在 APP 读取端的授权隔离
- 仓库：`sxna-web/XYmonihtml`
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 用户方向：按 VIP 管理员归属配置卡密动态分组；沿用管理员 scope 下多对多映射，不锁死一卡一组或一组一卡。

## 1. 复核发现与修正

### 1.1 FREE/CARD 授权来源隔离

发现 APP groups 读取在存在有效 CARD entitlement 时，旧查询把 `mode='free'` 也放进 card-admin legacy group 查询。这会让仅持有 CARD 卡密、没有该管理员 FREE grant 的设备也看到 FREE group，混淆两种授权来源。

已修正：
- CARD entitlement 只授权其 card mapping 配置的 CARD groups，以及原有 public/assigned 范围。
- FREE group 只通过该设备已有 `app_free_grants` 加入；CARD entitlement 本身不能隐式授予 FREE。
- FREE group 同时要求 `admin_app_perms.free_group_enabled = 1` 与 group `enabled = 1`。
- 关闭 FREE 开关只隐藏 FREE group，不删除/撤销既有 `app_free_grants`；重新启用后可恢复既有授权。
- FREE 开关关闭不影响同管理员下仍有效的 CARD groups。

### 1.2 CARD mapping 读取时再次核对卡密状态

发现设备授权 token 与 active entitlement 先完成读取，随后才查询 CARD mapping。为避免这两个查询之间卡密被停用/到期时仍返回分组，CARD mapping 查询新增当前卡密复核：
- 当前 `app_cards.admin_user_id` 与 mapping admin scope 一致；
- `status='used'`；
- `manual_disabled=0`；
- 卡密 `expires_at` 未到期；
- 同时仍要求 entitlement active、未到期、设备绑定匹配，且 token 对应 entitlement ID。

### 1.3 保留既有多卡/多管理员规则

- 一张卡可映射多个 CARD groups；一个 CARD group 可由同一管理员多张卡共享。
- 只有至少一张当前有效、token 匹配且仍 active mapping 到该组的卡，设备才继续获得该组。
- 不同 VIP 管理员隔离；FREE grants 按管理员独立合并，不因其他管理员卡密到期而消失。

## 2. 代码与测试

代码提交：
- `7e61ecbdc0e7961c34b4338783129663f664ae4a` — 移除 CARD entitlement 隐式授予 FREE，CARD mapping read 加入当前 card 状态复核。
- `50ec953e332d365eb66abb188a7c7ccdad1dce28` — FREE switch 查询与回归测试。
- `dfe65887378e777049a3e040caa41530211703ad` — 修正 FREE-only 分支多行 SQL 字符串语法，最终代码验证基线。

最新代码 CI：
- Run：`46232372949`
- 结论：SUCCESS
- 代码 HEAD：`dfe65887378e777049a3e040caa41530211703ad`
- SQLite schema：8/8
- Worker bulk catalog SQL：6/6
- CARD mapping/admin SQLite：28/28
- CARD SQL plan：12/12
- CARD D1 adapter：21/21
- CARD service/handler：28/28
- Worker integration：126/126
- 合计：**229 项**通过；Worker syntax PASS。

新增/强化 integration 回归：
- CARD entitlement 无 FREE grant 时，不返回 FREE group。
- FREE switch 关闭后，保留 grant 但不返回 FREE group。
- FREE switch 关闭时，CARD group 仍可见。
- entitlement token 初始校验后卡密被停用时，CARD mapping 查询不会再返回该组。

排障：
- Run `46232304378` 因 FREE-only 分支把多行 SQL 放入普通双引号字符串，Node 报 syntax error；改为模板字符串后 Run `46232372949` clean success。
- 前一轮 stale-card test 一度错误地从 V2 response 的 `data.groups` 取组；V2 正式结构是 `catalogs[].groups`，测试已修正后通过。
- 中间失败保留在 Actions 历史；最终以 Run `46232372949` 为准。

## 3. 文档归档

候选分支：
- API protocol 新增 2.6 节，明确 FREE/CARD 授权来源隔离、FREE switch 和 card status recheck。
- CARD adapter plan 追加 APP read-path 隔离记录。
- 候选文档提交：`1cd27010fec1871a851f0b1d1df9f2aafa92f927`。

main 分支本批归档：
- `AGENTS.md`
- 最新 AI 接手卡
- 开发进度与测试验收记录
- APP 6.00.50 A+B 主设计
- Worker 候选实施记录
- 本会话记录

## 4. 未验证与禁止事项

- 229 项是 GitHub runner 上 SQLite/mock-D1/Node 自动化验证；不是 Cloudflare D1、真实 Worker runtime、APP 真机或生产验证。
- 未执行真实 D1 DDL/DML；未修改 Cloudflare Secrets/bindings；未部署 Worker；未进入 Staging/生产；未合并 PR。
- APP V2 parser、Room atomic snapshot、last-known-good、WorkManager 24h cleanup、ACK-after-commit 仍未闭环；APP DEV1 修改版 ZIP 本体仍需核验。

## 5. 下一步

1. 完整超级管理员 owner-transfer 原子 service/API 尚未实现；当前 trigger 仅阻止 active mapping 时直接改 owner，不自动撤销关系。若实现，必须原子软撤销旧 owner mappings、写 history/catalog/audit，再改 owner；旧历史保持原 admin scope。
2. 评估单卡 100 组防御性技术上限与 history retention/archive；未经用户确认不得删除历史。
3. 取得并核验 APP DEV1 源码 ZIP，继续 APP V2 parser、Room 原子 snapshot、last-known-good、24h cleanup、ACK-after-commit。
4. 完成后再做 APP/Worker/D1 集成验收；真实环境操作仍需用户单独授权。

## 6. 回滚

- 本批仅候选分支 Worker 与测试变更；按提交逆序 revert，不改写历史。
- 未写真实 D1，因此没有生产数据回滚步骤。
- 文档仅追加；如需更正，追加更正记录。


## 2026-11-29｜第 652 批最终文档 CI 复核

- 候选代码验证：Run `46232372949` success，HEAD `dfe65887378e777049a3e040caa41530211703ad`，229 项通过。
- 候选协议/adapter plan 文档提交：`1cd27010fec1871a851f0b1d1df9f2aafa92f927`；文档批次 Run `46232532482` success，同样 229 项通过，Worker syntax PASS。
- main 本批归档 commit：`871708f008be5e03be4bafd104545921ec72f6a8`。
- 本轮仍未操作真实 D1、Cloudflare Secrets/bindings、Worker 部署、Staging/生产或 PR merge。
