# 第708批｜Worker49 线上 compatibility_date 只读取证路径与隔离环境复核

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-708
- main 起始 HEAD：`17bfe74c1defd2295d2575437c35c42eb429e51c`
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker 候选 HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- 本批性质：只读仓库复核、Cloudflare 官方 API/控制台取证流程核验、执行环境隔离能力复核。

## 1. 本批结论

状态：`LIVE_COMPATIBILITY_METADATA_NOT_ACCESSIBLE / OS_NETWORK_ISOLATION_UNAVAILABLE / MINIFLARE_SMOKE_NOT_RUN`。

1. 当前 main HEAD 为 `17bfe74c1defd2295d2575437c35c42eb429e51c`；Worker 候选分支 HEAD 仍为 `69e6d87861c065d03075be92b98b7bd32f7e8679`。
2. 当前 main 完整 Git tree 509 entries，未截断；没有发现 Wrangler 配置或 Cloudflare Worker deploy workflow；仓库代码搜索 `compatibility_date` 无命中。候选分支 Worker49 workflow 是离线测试 workflow，不是部署 workflow。
3. Worker49 源码注释仅表明运行时应保持用户当前配置的正式 D1 binding，binding 名称为 `DB`；它没有提供 Cloudflare script/service 名称、active deployment ID 或线上 runtime compatibility 元数据。不得把该注释当成线上配置证据。
4. 当前工具清单没有 Cloudflare 专用连接器；Plugin Directory 搜索 `Cloudflare Workers D1` 返回无匹配插件。已尝试读取已连接浏览器标签，但浏览器连接返回 originating browser context unavailable，无法查看用户 Cloudflare Dashboard。未要求用户提供 API token，也未读取/尝试任何 Secret。
5. Cloudflare 官方资料已核实出准确的只读取证步骤：Dashboard → Workers & Pages → 选择实际 Worker → Deployments → Active Deployment → 对应 Version detail；核验 `script_runtime.compatibility_date` 与 `script_runtime.compatibility_flags`。部署列表第一项是当前正在服务流量的最新部署；若为渐进部署，必须核对该 deployment 所含全部 version_id 和百分比分配。
6. API 只读路线：先 GET `/accounts/{account_id}/workers/scripts/{script_name}/deployments`，确认第一条部署和其全部 version_id/traffic percentage；再 GET `/accounts/{account_id}/workers/scripts/{script_name}/versions/{version_id}`，读取 `resources.script_runtime.compatibility_date` 与 `compatibility_flags`。只需读权限，不需要写权限；不得将 token 发给助手或放进 GitHub。
7. 当前运行环境再次盘点：Linux 6.18.57 x86_64、Node v22.16.0、npm 10.9.2；Docker、Podman、bubblewrap、iptables、nftables、firejail、nsjail 均不可用；`unshare -n true` 返回 Operation not permitted。虽然进程 uid 为 0，但无独立 network namespace，不能据 uid=0 推断具有 NET_ADMIN 或网络隔离能力。
8. 因此本批仍不安装/启动 Miniflare/workerd，不执行 smoke，不写 Harness 实现，不更改 CI。不得用 GitHub Actions 当前离线测试 workflow 绕过 Batch77 网络隔离要求。
9. 当前没有取得线上 active deployment/version 元数据。compatibility date 与 flags 仍为 UNKNOWN，不能宣称 Miniflare 测试配置与生产一致。

## 2. 本批重新核对的仓库文件

- `AGENTS.md`：blob `1bbd7c32f0cb4f01ce5d4732efd1ed3caede0a0b`。
- `README.md`：blob `c5db2848197225c4356dcb26877821dc77b720d0`。
- 最新 AI 接手卡：`docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`，blob `585c1f9c09e8570752de4ab44cec26e1954e7ba2`。
- 功能基线：`docs/星跃管理平台V2.5_功能基线与权限验收规范.md`，blob `dc8f6fcc0f3e2f8ac18ccdb638e34ace1fd1386e`。
- 开发进度：`docs/星跃管理平台V2.5_开发进度与测试验收记录.md`，blob `4583b9747380bce5ed2cd30ec3acb2c8cca89c80`。
- 工具可靠性总方案：`docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md`，blob `b990752ff3080c96eaf64fd5ffdd08f1fd824889`。
- 第707批报告：`docs/audits/StarJump_Worker49_MiniflareSmokeTest准入门槛与compatibility_date证据审计_第707批_2026-11-30.md`，blob `9743e2a1140931070cf041ee8d880932353fa5f6`。
- 第707批会话：`docs/handoffs/sessions/2026-11-30-707-worker49-miniflare-smoke-admission-and-compatibility-date.md`，blob `79bb6c552f5c5ce9b4ff4aa9e9d4cff553a637c9`。
- Batch77 准入契约：`backend/worker/V2.5-DEV-B1-APP-IDENTITY-77/D1-HARNESS-ADMISSION-CONTRACT.md`，blob `d4007650b0b47d5409118f94b7e94bdcee21bbf1`。

## 3. Cloudflare 线上元数据的准确取证方法

### 3.1 Dashboard（不需要向助手提供凭据）

1. 登录 Cloudflare Dashboard。
2. 打开 Workers & Pages。
3. 选择实际承载星跃后端流量的 Worker。
4. 打开 Deployments，定位 Active Deployment。
5. 查看部署包含的版本（如有 gradual deployment，记录全部版本与流量百分比）。
6. 打开对应版本详情，记录：
   - Worker/script 名称（可对外展示的名称即可）；
   - deployment 创建时间或版本号；
   - version ID（可部分遮盖）；
   - `compatibility_date`；
   - `compatibility_flags`（若为空，标记为空；不能自行补值）。

官方控制台路径：Workers & Pages → 选择 Worker → Deployments。Deployment 是当前实际分配流量的版本集合，不等同于最新上传但未部署的版本。

### 3.2 API（只读）

1. List deployments：
   `GET /accounts/{account_id}/workers/scripts/{script_name}/deployments`
   官方说明返回列表第一项是最新且正在提供流量的部署。记录 deployment ID、versions[].version_id 和 percentage。
2. Get version detail：
   `GET /accounts/{account_id}/workers/scripts/{script_name}/versions/{version_id}`
   读取响应中的 `result.resources.script_runtime.compatibility_date` 和 `compatibility_flags`。
3. 若 active deployment 有两个版本，必须分别读取两个 version detail；不能只看上传时间最新的版本。
4. 所需 API 权限采用 Workers Scripts Read / Workers Metadata Read-Only 等符合账户角色的只读权限。不得创建写权限 token，不得读取 Secrets，不得把任何 token、Account ID、私有域名或敏感绑定内容发到聊天或提交到 GitHub。

### 3.3 用户可提供的最小非敏感证据

只需提供 Active Deployment 的版本详情截图，或手动抄录以下字段：
- Worker 显示名称（可遮盖）；
- 当前 Active Deployment 的版本号/创建时间；
- `compatibility_date`；
- `compatibility_flags`；
- 若有渐进部署，所有 active version 的流量百分比。

请遮盖邮箱、Account ID、域名、Token、Secret、D1 database ID、binding value 和其他凭据。只提供上述运行时字段足以继续判断；不要发送 API Token。

## 4. OS 级隔离环境复核

只执行能力查询，没有更改主机网络配置：
- `uname -srm` → Linux 6.18.57 x86_64
- `node -v` → v22.16.0
- `npm -v` → 10.9.2
- `command -v docker/podman/bwrap/iptables/nft/firejail/nsjail` → 全部不可用
- `unshare -n true` → exit 1，`Operation not permitted`
- uid → 0；但 `CapEff` 不包含可用的网络管理能力，不能据 uid=0 视为可隔离。
- 当前容器网络 namespace 与宿主共享，不能安全运行 Miniflare/workerd 进程。

可接受的未来运行环境：
- 专用 Linux VM，或 Docker/Podman 容器 `--network none`；
- 依赖先在外部准备并校验 lockfile/hash，运行时容器无外网；
- 容器仅挂载仓库只读目录和必要临时目录；
- Worker 全局 fetch 仍使用 Miniflare fetchMock.disableNetConnect 双重拦截；
- 测试只使用合成内存 D1，不配置 Cloudflare 远端 binding、Secrets 或 Wrangler remote mode；
- 运行前通过 OS 网络检查确认只有 loopback，无默认外网路由；运行后保存日志与退出码。

当前未创建 GitHub Actions 网络隔离探针，因为这会新增联网 CI 工作流，与当前离线 CI/Batch77 网络访问限制冲突；不通过扩大 CI 网络权限来绕开隔离要求。

## 5. 本批实际执行边界

- GitHub：只读检查仓库 refs、tree、文件和搜索。
- Cloudflare：未连接；未访问 Dashboard/API；未读取账户/Secrets/bindings；未执行部署或配置修改。
- Miniflare/workerd：未安装、未启动、未测试。
- D1：真实 D1 未连接，未执行 SQL/DDL/DML。
- APP/Worker/候选 DDL/API/测试代码/workflow：未修改。
- H3 异 hash 409 与 H2 同代 hash guard：未实施，APP DEV-A2 跨进程重启 hash 稳定性证据仍不足。
- CI：未新增工作流、未增加网络权限或凭据。
- 部署/merge：均未执行。

## 6. 第709批唯一优先任务

1. 取得 Cloudflare Dashboard Active Deployment 的最小非敏感版本详情（compatibility_date、flags、active version/traffic split）；若用户无法提供，继续保持 UNKNOWN，不索取 token。
2. 准备真正具备 OS 级禁网能力的独立 VM/container；优先使用 `--network none` 的隔离容器，不把当前受限容器当作安全边界。
3. 仅在隔离环境验证后，再实施 Miniflare 4.20260730.0 最小 smoke test；Miniflare 仍只连接合成内存 D1。
4. 不接入现有离线 CI，不连接真实 D1，不部署/merge，不读取 Secrets。
5. 不实施异 hash 409/H2 guard，除非 APP 双端稳定性证据另行补齐并完成独立审查。

## 7. 官方依据

- Workers Versions & Deployments：Dashboard 导航、部署与版本的关系、active traffic 概念。
  https://developers.cloudflare.com/workers/versions-and-deployments/
- List Worker Deployments：部署列表第一项是当前服务流量的最新部署；API 只读路径与权限。
  https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/deployments/methods/list/
- Get Worker Script Version：版本响应 `resources.script_runtime.compatibility_date` / `compatibility_flags` 字段。
  https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/versions/methods/get/
- Get Worker Deployment：
  https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/deployments/methods/get/
