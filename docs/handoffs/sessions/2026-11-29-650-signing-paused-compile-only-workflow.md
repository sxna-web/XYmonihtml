# 2026-11-29｜StarJump APP 6.00.50 签名暂缓与 Compile-only 工作流调整

- 项目：StarJump APP 6.00.50 DEV
- 仓库：`sxna-web/XYmonihtml`
- 分支：`main`
- 本次用户决定：签名密钥生成/备份先跳过，继续推进不依赖密钥的工作。
- 本记录性质：真实工作记录；不代表本轮重新运行了 Android 构建。

## 1. 开始前读取资料

已从 GitHub main 读取并核对：
- `AGENTS.md`，blob SHA `52c0ef7f432d587c156083f325647abadc666f39`
- `README.md`，blob SHA `5f44ae8abb27bc9539e1cd53d1ee4aaffc984cc5`
- `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`，blob SHA `48d2a1f7fb5a54923a21d572766bf7a43da05071`
- `docs/星跃管理平台V2.5_功能基线与权限验收规范.md`，blob SHA `dc8f6fcc0f3e2f8ac18ccdb638e34ace1fd1386e`
- `docs/星跃管理平台V2.5_开发进度与测试验收记录.md`，读取时 blob SHA `e29ce0eca0400cb1b8f44cea255ba662c1a0ec9f`
- 工具可靠性总方案，blob SHA `bc574c337386910bd6b160aa89fc429768cd95af`
- APP 未签名 CI 审计记录，blob SHA `ad732e3ba5f20832df617acf3e3582b6e6201059`
- 6.00.50 DEV 基线报告，blob SHA `22028bd1c3db31666c0142801d3b27010bbb4a11`
- 当前工作流原始 blob SHA `a157bf3657982cfe3791c916aa6f5f85e37d6645`

## 2. 用户决定

- 用户明确表示签名密钥可以先跳过。
- 因此本轮不生成、不配置或上传任何签名密钥；不创建 GitHub Secrets；不执行签名构建。
- 签名仍是未来交付可安装 APK 的必要条件。本轮继续其他工作，但不得把未签名 APK 交付或称为可安装版本。

## 3. 实际修改

修改文件：
- `.github/workflows/starjump-app-650-build.yml`

变更：
1. 保留 6.00.50 固定源码 ZIP 路径校验与解压。
2. 保留 Java 21、Go、Android SDK、LibCore AAR 初始化和 `app:assembleOssRelease` 编译步骤。
3. 保留 APK 元数据断言：package `com.xingyue.app`、versionName `6.00.50`、versionCode `360`、label `星跃`。
4. 删除 `actions/upload-artifact@v4` APK 上传步骤。
5. 增加 GitHub Step Summary 与 notice，明确当前工作流是 compile-only，签名暂停，不导出 APK Artifact。
6. 修正 shell `printf '%s\\n'` 转义，复读确认实际文件为标准 `printf '%s\n'`。

提交：
- 首次调整 commit：`e246d03f8495a5e5c035933d2fbb85e6365476dc`
- shell 转义修正 commit：`ec48f01ffbe79e1770573ebe98bd21f9251379cb`
- 最终工作流 blob SHA（read-back）：`334673d12758161887763ee399bf68d148be1548`

## 4. 核验与测试

已执行：
- GitHub update_file 修改工作流。
- GitHub fetch_file 重新读取修改后的工作流。
- Read-back 确认：
  - 不再包含 `actions/upload-artifact`；
  - 包含 compile-only/no APK export 说明；
  - 包含 signing paused 说明；
  - 6.00.50 / versionCode 360 元数据断言仍存在；
  - `printf '%s\n'` shell 转义正确。

未执行：
- 本轮未重新运行 GitHub Actions。
- 未重新执行 Gradle 编译。
- 未生成/签名/验签 APK。
- 未做真机安装、Room instrumentation、Keystore runtime 测试。
- 未读取或修改 GitHub Secrets。
- 未修改 Worker、D1、Cloudflare；未执行 DDL/DML；未部署生产；未合并后端 PR。

因此当前只证明工作流文本已更新并 read-back 核对，不证明新工作流运行成功。

## 5. 当前阻塞与风险

- 上一轮 Actions run `46184869195` 编译成功，但 APK 未签名；该历史 Artifact 不可作为安装包。
- 新工作流不会上传 APK Artifact。即使 Actions 编译成功，也只代表 compile-only。
- Gradle 源码配置尚未从 ZIP 中完整读取，故没有臆测 signingConfig 属性或改动 APK Gradle 文件。
- 本轮未能从当前工作环境恢复 ZIP 的本地解压副本；GitHub binary ZIP text fetch 不提供可读源码内容。需要后续通过可用的文件读取/解包路径恢复真实源码后，再审查 `app/build.gradle.kts`。
- 签名密钥生成和备份由用户决定暂缓，尚不存在任何 keystore/password/certificate/Base64 backup 文件或 GitHub Secrets。

## 6. 回滚

如需恢复旧的 APK Artifact 上传行为，可将 workflow 回滚到本轮之前版本，但不建议这样做，因为旧流程会上传未签名 APK。
- 回滚前 blob：`a157bf3657982cfe3791c916aa6f5f85e37d6645`
- 当前安全版 blob：`334673d12758161887763ee399bf68d148be1548`

## 7. 下一步

1. 先确认本次 workflow push 是否产生 Actions run，并检查其结论和 job 日志；若不能取得运行证据，不标记为通过。
2. 找到可读取/解包 6.00.50 ZIP 的工具路径，审查 Gradle release variant、Room migrations、EntitlementStore token expiry/filtering 与 legacy migration error handling。
3. 不依赖签名密钥的情况下继续补充离线测试和源码修复。
4. 签名密钥、GitHub Secrets、apksigner verify 和真机安装验收仍保留为上线前阻断项。

数据库/API/Worker/APP 部署状态：本轮没有 D1/API/Worker 运行测试，没有生产部署。
