# 私版构建目录

- assets/starjump_prefill.properties：构建前改 purchase_url（必填）与 skip_activation
- patches/：私版补丁，在公版补丁之后应用
- release-version.txt：私版版本号（建议 6.10.x，独立于公版 6.01.x）

构建由 .github/workflows/starjump-private-signed.yml 触发，产物在 artifacts/starjump-private。
