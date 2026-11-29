# 第668批会话记录｜首次 FREE grant 目录 generation 原子更新

日期：2026-11-29
项目：星跃管理平台 V2.5 / APP 动态分组 A+B
Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`

## 1. 本批目标与恢复依据

- 接续第667批 FREE visibility generation 修复，继续核对 APP 可见性变化路径。
- 读取/复核当前 Worker 候选代码、FREE grant 路由、APP groups V2 catalog generation 逻辑、集成测试与第667批归档。
- 本批仅修改候选 Worker 与测试，不触碰 main 业务代码、真实 D1、Cloudflare 或生产环境。

## 2. 新发现的问题

首次调用 `POST /api/app/free-grant` 会新增 `app_free_grants(device_id, admin_user_id)`，使该设备可能开始看到管理员 FREE 分组；但原实现直接单条 INSERT，没有推进该管理员目录 generation。

通常新设备首次加入时可能尚无该管理员 catalog scope；但对已存在 entitlement/admin scope、历史数据补领或其他已知管理员目录的设备，grant 增加可能改变同一 admin catalog 内容却不改变 generation。APP DEV-A2 对同 generation 内容变化采取拒绝覆盖 LKG 的策略，因此该路径需要原子 generation refresh。

## 3. 实施修改

文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`

- 已存在 FREE grant：直接返回原授权，`already_granted=true`，不再写入 grant 或生成无意义目录事件。
- 首次领取：先读取目标管理员当前分组集合，构造 admin-scoped refresh plan。
- 将 group-set guard、grant 不存在断言、分享编号仍属于目标管理员断言、FREE 开关仍开启断言、grant INSERT 与该管理员 group refresh events 放入同一 D1 batch。
- 并发重复领取：CAS 断言失败后重新读取 grant；若另一请求已成功创建，则幂等返回原授权；若未创建且 FREE 已关闭则返回 403，否则返回 409 `FREE_GRANT_STATE_CHANGED`。
- 不把 device ID 放入目录事件 payload；不修改/删除其他管理员 grant；不撤销历史 FREE grant。
- 若管理员没有任何 APP 分组，则无目录事件可写；后续创建分组本身会推进 generation。
- Worker 代码提交：`eefb48d9f43fc362904f6b7e3422aa0a1d536f8d`。

测试文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`

- 扩展 FREE grant 测试：首次领取必须与目标管理员目录事件同批提交，事件仅属于目标管理员；重复领取不重复插入 grant、不重复推进 generation；不同设备可独立领取。
- 测试提交：`548c250f826c6bf371304a006e1fc87a6ee341af`。

## 4. CI 失败与最终通过

- Run #283 / `46263381625`：失败，原因是旧集成测试仍断言重复领取会再次执行 INSERT（旧实现行为）；新实现按幂等要求在发现原 grant 后直接返回，旧断言与新行为不符。不是 Worker 语法或业务测试逻辑失败。
- 已更新测试断言，Run #284 / `46263415153`：SUCCESS，head `548c250f826c6bf371304a006e1fc87a6ee341af`。
- Worker handler integration：146/146 PASS，0 failed。
- Worker syntax：PASS。
- 其他隔离 Python/Node 测试组分别 25、8、7、28、12、21、28、8、10 项均 PASS；合计 293 项自动化测试通过。
- 最终复读 blob：
  - Worker.js：`8b91ea34c185c80d855fb9670ed21b3e44ef8d2e`
  - worker-handler.integration.test.mjs：`b87490c30fde9a30f12a987f99346937de4ad839`
- 候选分支当前 HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`。

测试边界：
- 仅 GitHub Actions runner 的 SQLite/mock-D1/Node 自动化验证；集成测试验证 batch 结构、管理员范围和幂等调用路径。
- 未执行真实 D1 并发竞态/事务测试、Cloudflare Worker runtime、Staging/生产或 APP 真机端到端。
- 未执行 DDL/DML、未部署、未修改 Secrets/bindings、未合并 PR。

## 5. 与第667批合并后的当前状态

- 第667批已修复 `PUT /api/super/app-perms/:adminId` 修改 `free_group_enabled` 时推进目标管理员 generation。
- 第668批补齐首次 `app_free_grant` 创建时的目标管理员 generation refresh。
- FREE 开关关闭仍只隐藏 FREE group，不删除 grant；CARD groups 不受 FREE 开关影响。
- 两批候选改动都保持在独立 Worker 分支；main 业务代码未改。

## 6. 影响、回滚与下一步

- 影响：候选 Worker 的 FREE grant 公共领取路由及对应集成测试。
- 数据库结构：无 schema/DDL 变更。
- 回滚：仅在候选分支 revert `eefb48d9f43fc362904f6b7e3422aa0a1d536f8d` 与 `548c250f826c6bf371304a006e1fc87a6ee341af`；保留第667批修复或按需单独回滚；不触碰 main/生产。
- 下一步：继续审计其他 APP-visible mutation paths（CARD mapping replace/remove、membership、entitlement expiry/rebind、source/node sync）是否均同批推进正确 admin generation；然后形成最终覆盖矩阵与独立复核。
- DEV-A2 ZIP/PATCH 仍未在 GitHub 归档目录核验到；文件出现后先校验 size/SHA/Git blob，再运行 Android build。不要要求用户重复上传已经确认存在的文件。
