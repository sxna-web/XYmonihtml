# 6.00.93 构建与版本命名

## 产物命名（2026-12-05 起）

- 安装包：`xingyue-<VERSION_NAME>.apk`，例如 `xingyue-6.00.94.apk`
- 构建机同时保留一个稳定别名：`xingyue-latest.apk`
- 源码包：导出时按 `xingyue-<VERSION_NAME>-source.zip` 命名（原始基线 ZIP 不改名，工作流仍按原路径读取）

## 每次改动都要升版本

修改 `release-version.txt` 后再提交：

```
VERSION_NAME=6.00.94
VERSION_CODE=122
```

- `VERSION_NAME` 决定 APK 文件名与界面上的版本号；
- `VERSION_CODE` 每次必须递增（Gradle 里会 ×5 作为 versionCode），否则 APP 的更新检测认为不是新版本；
- 工作流在构建前用 sed 写入 `nb4a.properties`，不需要改源码 ZIP；
- 只改补丁或版本文件都会触发 `StarJump 6.00.93 Signed APK` 工作流（推送 `ai/**`）。

## 交付位置

- 手机：`/sdcard/Download/DSH-Go/xingyue-<VERSION_NAME>.apk`
- 仓库分支：`artifacts/starjump-693`（`xingyue-<VERSION_NAME>.apk` + `xingyue-latest.apk` + `SHA256SUMS`）
