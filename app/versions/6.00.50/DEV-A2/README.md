# StarJump APP 6.00.50 DEV-A2 归档目录

本目录保存 DEV-A2 完整源码包及从 DEV-A1 增量升级的补丁。DEV-A1 归档保持不变。

## 请上传两个文件

1. `StarJump-6.00.50-DynamicGroups-AB-DEV-A2-source.zip`
   - 大小：2,432,258 bytes
   - SHA-256：`5c3decb10525091c634d3fc6a6c677c708e4c7e34f8e1e674ce97cbb78735d13`

2. `StarJump-6.00.50-DynamicGroups-AB-DEV-A1-to-DEV-A2.patch`
   - 大小：136,676 bytes
   - SHA-256：`eb8f95a1919c1815347ae808d207153a5a37800635bd7466f51686801a185868`

## 上传规则

- 保留文件名，上传到本目录（GitHub 仓库 `sxna-web/XYmonihtml` 的 `main` 分支）。
- 不覆盖 DEV-A1 的任何文件，也不覆盖原始 6.00.50 源码包。
- 完整 ZIP 是独立可解压源码；补丁只用于从 DEV-A1 增量更新到 DEV-A2。
- 上传后核对大小与 SHA-256，再登记归档。
- DEV-A2 仍是内部开发源码，尚未完成完整 Gradle/真机/生产验证，不是发布 APK。
- 当前 API 默认地址仍为候选 staging 域名；正式使用前必须确认并配置生产 API 域名。
