# 星跃 APP DEV-A2 第786批｜DeviceIdentity测试探针构建链路审查与实施门槛

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-786
- 候选分支：`feature/starjump-app-dev-a2-rebuild`
- 审查基线：候选HEAD `eb51976f63d4076a97d39419f9dda1aa7f38572a`
- 本批类型：只读构建链路审查；未修改候选源码或 workflow。

## 1. 已复核内容

已重新读取仓库 `AGENTS.md`、V2.5功能基线、工具可靠性总方案、总进度、最新AI接手卡、DEV-A2 README及第785批报告/会话。项目保护边界继续有效：不接触真实D1、不改Secrets、不部署、不合并候选分支；备份恢复策略A/B仍待用户决定，H1仍不得冻结。

从Run179候选source ZIP复核：
- `StarJumpDeviceIdentity` 以 `noBackupFilesDir` 为默认存储目录，AtomicFile + fd.sync + OS FileChannel lock + 进程内同步。
- 当前方法直接硬编码文件名和SharedPreferences名称；若要安全测试损坏文件、legacy迁移及并发，不应清理真实身份文件，需增加可选测试隔离目录/偏好名称，默认参数保持原生产行为。
- Gradle未配置自定义sourceSets；Android默认 `src/debug` source set可用于debug-only探针。
- 主Manifest已有多个 `:bg` 组件，但生产代码中直接调用DeviceIdentity的已知调用点仍只有ActivationActivity（主进程）。

## 2. 新发现的构建链路阻塞

候选workflow：
`.github/workflows/dev-a2-rebuild-validation.yml`

当前“Preserve clean DEV-A1 baseline and apply phase-1 overlay”步骤只复制：
- `app/src/main`
- `app/src/test`
- `app/src/androidTest`

没有复制 `app/src/debug`。

后续“Build and verify DEV-A2 source and patch”步骤的 `git add` 白名单也只包含main/test/androidTest，未包含debug。故仅向仓库overlay新增debug Manifest/Service，当前CI仍不会把它们复制进Gradle项目，也不会进入source ZIP/PATCH。必须先同步修正workflow复制、Git暂存与归档检查，否则会出现“仓库有测试探针、CI实际未构建”的假象。

当前workflow还没有明确检查Release合并Manifest不含测试Service的断言。实施时必须增加Release manifest merge及无探针断言；不能仅凭Service位于src/debug就把Release隔离标为已验证。

## 3. 下一阶段实施设计（未实施）

1. 在 `StarJumpDeviceIdentity` 增加可选的测试隔离存储目录和测试专用Preferences参数；默认值仍严格指向既有 `noBackupFilesDir` / 原Preferences key，不改变生产路径。
2. 新增 `app/src/debug/AndroidManifest.xml` 与debug-only Service，固定运行在目标应用 `:bg` 进程，`exported=false`；Service通过Messenger返回PID/UID/进程名/identity，避免暴露外部组件接口。
3. 新增Instrumentation测试：目标应用UID核验、主进程与:bg PID不同、双端并发唯一ID、重复读取稳定、legacy迁移优先级、损坏文件fail-closed。
4. 所有用例使用 `noBackupFilesDir` 下唯一临时子目录和唯一Preferences名称；不删除或覆盖应用既有device identity。
5. 对:bg进程重启测试采用明确的进程终止/重连步骤；若无法证明进程确实重启，则该项保持BLOCKED，不以Service解绑/重绑定冒充重启。
6. workflow复制并暂存 `src/debug`；生成Release merged manifest后检查探针类不存在；source ZIP检查debug文件存在、Release Manifest不含探针。
7. 通过Run后逐项检查instrumentation XML、测试进程PID/UID证据、merged manifest、source/PATCH SHA；不得把debug instrumentation通过扩大成真机或生产E2E。

## 4. 本批状态与边界

- DeviceIdentity生产实现：已有候选代码，未改动。
- debug-only探针：未实现。
- 跨进程并发、进程重启、设备文件损坏测试：未执行。
- Release Manifest隔离：尚未验证。
- Room instrumentation第784批3/3仍是既有有效证据，不受本批影响。
- Room业务apply/H2 ACK/H3 cleanup仍未实现；H1仍CANDIDATE / NOT FROZEN。
- 真实D1/Worker/API生产、Secrets、部署、合并、真机E2E均未执行。

## 5. 下一批第一优先任务

先对候选workflow与overlay实施最小修改，使 `src/debug` 能被复制、构建、打包，并加入Release merged manifest排除探针的硬断言；然后再新增隔离存储参数、debug Service与instrumentation测试。完成前不宣称已具备可信的跨进程测试入口。


## 6. 第786批后续实施：workflow门禁修正（已提交，CI待完成）

- 已更新候选分支 `.github/workflows/dev-a2-rebuild-validation.yml`，commit `32d0e5cac13c27eff8dd6175b9fa2b3916eb47d3`，blob `575699c4841d7f6c8948d2a08b28e709e4a079e0`。
- 新增可选 `src/debug` overlay复制；当目录存在时加入候选Git暂存与source ZIP校验。
- Release构建步骤增加 `processOssReleaseMainManifest`，并在合并Manifest中检查不得出现 `StarJumpDeviceIdentityProbeService`。
- 已从GitHub重新读取workflow，blob SHA与提交返回一致；关键复制、Release guard、debug ZIP检查文本均存在。
- Push自动触发Run #180：ID `46562259916`，Job `142352421345`，head SHA与workflow commit一致。最近核验状态为IN_PROGRESS，停留在Set up Android SDK；尚无成功/失败结论，尚无测试报告或源码Artifact可核验。
- 本次workflow更新不含debug探针源码，因此当前Run只验证构建链路门禁本身；探针和跨进程测试尚未加入。
