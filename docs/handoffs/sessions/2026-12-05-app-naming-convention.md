# 2026-12-05｜APP 产物命名规范：xingyue-<版本>.apk（6.00.94 起）

- 用户要求：`starjump-6.00.93-keepalive.apk` 这类名字改为 `xingyue-6.00.93.apk`；每一版 6.00.93 之后要递增（94、95…），否则不好识别；源码包/压缩包也尽量这样命名，不影响正常使用。
- 分支 `ai/app-693-ads`，提交 `0d453ce`（工作流）＋ `4b1697c`/`7e96903`（首版尝试与修复）。

## 1. 实现方式

- 新增 `app/versions/6.00.93/release-version.txt`：
  ```
  VERSION_NAME=6.00.94
  VERSION_CODE=122
  ```
- 构建前 `Set release version` 步骤把它写入源码树的 `nb4a.properties`（`VERSION_NAME` / `VERSION_CODE`），Gradle 仍按原逻辑把 versionCode ×5（122 → 610）。
- 产物命名：
  - 安装包：`xingyue-<VERSION_NAME>.apk`（如 `xingyue-6.00.94.apk`）
  - 稳定别名：`xingyue-latest.apk`
  - 未签名中间件：`xingyue-<VERSION_NAME>-arm64-v8a-unsigned.apk`
  - Release 标签：`xingyue-<VERSION_NAME>`
- 手机交付位置：`/sdcard/Download/DSH-Go/xingyue-<VERSION_NAME>.apk`
- 源码包：导出时按 `xingyue-<VERSION_NAME>-source.zip` 命名；原始基线 ZIP 不改名（工作流按原路径读取），避免打断构建。
- 触发条件新增 `app/versions/6.00.93/release-version.txt`，改版本号即可触发构建。

## 2. 升级规则（以后每个补丁都要做）

1. 改 `release-version.txt`：`VERSION_NAME` +0.01（6.00.94 → 6.00.95），`VERSION_CODE` +1；
2. 提交并推送 `ai/app-693-ads`；
3. 产物自动按新名字发布到 `artifacts/starjump-693`，手机端按新名字放包。

## 3. 本次构建

- run19（`7e96903`）失败：`Verify APK` 里残留旧路径 `sha256sum "$RUNNER_TEMP/starjump-unsigned.apk"`；已改正。
- run19 重跑（`0d453ce`）时 `Init Gradle assets` 瞬时失败一次，加日志输出后 run20 成功。
- run20（`47382969103`）Build + Sign success：
  - `xingyue-6.00.94.apk`，17,216,192 bytes，SHA-256 `665b229a4716ef032e4724f1cc6c89972b80b2e46e1b0418892a5dd84ee21b8e`
  - 版本校验由工作流 aapt 断言 `versionName='6.00.94'` 通过
  - 手机：`Download/DSH-Go/xingyue-6.00.94.apk`；旧的 `starjump-6.00.93-keepalive2.apk` 已改名为 `xingyue-6.00.93.apk`

## 4. 待办

- 旧的 `starjump-6.00.93-*.apk` 仍留在手机下载目录，用户可自行删除；未擅自删除。
- 后台（admin）里的 APP 下载地址仍是旧链接，需要时再改。
