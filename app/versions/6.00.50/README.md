# StarJump APP 6.00.50

**唯一后续开发基线：6.00.50 DEV。**

- 源码包目标路径：`app/versions/6.00.50/StarJump-6.00.50-source.zip`
- 源码包 SHA-256：`1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`
- 项目版本号：6.00.50
- 项目 VERSION_CODE：72
- 预期 APK versionCode：360
- applicationId：com.xingyue.app

6.00.47 与 6.00.48 只读保留，不再作为开发起点。不要删除历史源包，不要覆盖版本目录。

**注意：** 6.00.50 ZIP 已生成并交付用户，但目前尚待上传到此目录。文件不存在时，后续 AI 必须先向用户索取/请用户上传该 ZIP，不能擅自改用 47 或 48。


## 源码上传状态更正（2026-11-29）

6.00.50 原始源码 ZIP 已上传到本目录：Git blob SHA 176f88023962f27c759157f456cb85e0b295b563，大小 2,355,724 bytes，SHA-256 1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018。此前“尚待上传”的段落为历史状态，以本段为准。

注意：该 ZIP 是不可覆盖的 6.00.50 原始基线，内部仍含旧 ReferenceSubscription 五槽位源码；后续必须从独立 DEV 副本移除旧实现，不得修改或覆盖原始 ZIP。DEV1 动态分组源码 ZIP 尚未上传 GitHub。


## DEV-A1 / DEV-A2 归档状态更正（2026-11-29）

此前“DEV1 动态分组源码 ZIP 尚未上传”的说明是历史状态。当前以以下状态为准：

- DEV-A1 已上传并核验：`DEV-A1/StarJump-6.00.50-DynamicGroups-AB-DEV-A1-source.zip`（2,414,756 bytes，SHA-256 `a34056f93b8f41f56690093cdc874ab11c8144fa8141fb7823e5a6bbd507fb0c`）；对应补丁也已上传并核验。
- DEV-A2 上传目录：`DEV-A2/`，目前只有 README，完整源码 ZIP 与 DEV-A1→DEV-A2 补丁等待用户上传。
- DEV-A2 详细实施记录见 [DEV-A2 APP 动态同步主链路实施记录](../../../docs/app/versions/6.00.50/APP_动态分组A+B_DEV-A2_APP动态同步主链路实施记录_2026-11-29.md)。
- 原始 6.00.50 ZIP 继续保持不可覆盖；DEV-A1 与 DEV-A2 都是独立开发副本。
- DEV-A2 未完成完整 Android Gradle/真机/生产验证，不是发布 APK。
