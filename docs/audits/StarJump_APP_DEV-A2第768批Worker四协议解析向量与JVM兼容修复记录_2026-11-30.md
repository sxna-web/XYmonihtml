# 星跃 APP DEV-A2 第768批｜Worker四协议解析向量与JVM兼容修复记录

日期：2026-11-30  
项目：APP 6.00.50 DEV-A2 隔离候选  
候选分支：`feature/starjump-app-dev-a2-rebuild`  
本记录状态：**修复已提交；最终CI验证进行中**

## 1. 本批目标与范围

在已完成的纯内存 Snapshot Apply Planner 之后，为 Worker49 当前订阅导入的四种协议建立 APP 真实 URI 解析正向测试：VLESS、VMess、Trojan、Shadowsocks。覆盖 IPv6、默认端口、百分号编码、VMess Base64 JSON 和 Shadowsocks 凭据格式。

仅修改 APP 隔离候选 overlay 与候选构建 workflow。不得连接真实 D1、执行生产 SQL/PRAGMA/DDL/DML、读取 Secrets、部署 Worker/APP、合并 main 或 cherry-pick。

## 2. 实际修改

候选分支累计相关提交：

- `bf6f1c8539b996ab420568953228376e01a8e2df`：增加四种协议解析向量。
- `f9c6cdb136aa0e64d25eb819edf6c1726db46d13`：增加 Android Socket 隐藏方法延迟反射补丁脚本。
- `fda6992872bac13a70c01aecaa27ccf11457b22e`：将 SS 向量调整为解析器实际支持的 method:password@IPv6:port 形式。
- `14cf7273b7a14966c0b0f5878a6db13fead577ac`：workflow 应用并 stage Utils.kt 修订。
- `7528abbcbefccba79d2e5d63679f731eece2e5bf`：修正 FileDescriptor 反射声明匹配脚本。
- `f2bb19f84d80c7cca1091f10357c767056f6d466`：准确重命名 Shadowsocks 测试。
- `6926b0741d2075d7fef85ee0198d7306bf21fb21`：增加 V2Ray 可选回退日志保护脚本。
- `242796268e1c2db24ead96afd26109e720c1447a`：workflow 应用并 stage V2RayFmt.kt 修订。

主要文件：

- `app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/test/java/io/nekohasekai/sagernet/starjump/StarJumpRemoteNodeParserTest.kt`
- `app/versions/6.00.50/DEV-A2/rebuild-overlay/dev-a2-tests/apply_jvm_socket_reflection_fix.py`
- `app/versions/6.00.50/DEV-A2/rebuild-overlay/dev-a2-tests/guard_v2ray_parser_logging.py`
- `.github/workflows/dev-a2-rebuild-validation.yml`

构建脚本从干净 DEV-A1 基线应用补丁脚本，随后将最终的 `Utils.kt` 与 `V2RayFmt.kt` 纳入 DEV-A1→DEV-A2 patch。测试脚本自身不进入交付源码 ZIP。

## 3. 失败证据与根因

### Run #87

- Run：`46440884417`，commit `bf6f1c8539b996ab420568953228376e01a8e2df`。
- 结果：FAIL；45 tests，3 failed。
- 报告 Artifact：`15389686848`。
- VLESS/VMess 失败根因：`Utils.kt` 在 Kotlin 文件初始化时立即反射查找 Android 隐藏方法 `Socket.getFileDescriptor$`；JVM 运行时不存在该方法，导致 `ExceptionInInitializerError`。
- SS 失败根因：原测试 URI 的 Base64 userinfo + @host 组合不符合项目 `parseShadowsocks` 当前分支期望的输入格式。

### Run #92

- Run：`46442942349`，commit `f2bb19f84d80c7cca1091f10357c767056f6d466`。
- 结果：FAIL；45 tests，2 failed；SS 正向向量已通过。
- 报告 Artifact：`15390032585`。
- VLESS/VMess 新根因：V2Ray fallback catch 调用 `Logs.i`，进而加载 `libcore.Libcore`；JVM unit-test classpath 未加载 `gojni`，触发 `UnsatisfiedLinkError`，阻断真实解析流程。

## 4. 已实施修复

1. `Utils.kt` 中 Socket/FileDescriptor 隐藏方法反射改为 Kotlin lazy delegate。Android 真正访问对应属性时仍执行原反射；不再因加载整个 UtilsKt 类而在 JVM 测试初始化阶段失败。
2. SS 测试向量改为 Worker49 与 APP 当前解析器都支持的 method:password@IPv6:port 形式，避免把不支持的编码变体当作核心协议要求。
3. `V2RayFmt.kt` 两处可选 fallback 日志调用用 `runCatching` 保护。日志/原生库不可用时不应中断解析器继续尝试下一种格式；Android 环境正常时原日志调用仍照常执行。
4. workflow 已将两处基线源码修订纳入最终 patch staging，确保测试所用修订不会只存在于 CI 临时工作目录。

本地只对两段补丁脚本做了静态替换计数验证：Utils 两个声明各匹配一次；V2Ray 两处日志各匹配一次。未声称本地执行 Android/Gradle 测试。

## 5. 最新验证状态

- 最新候选 HEAD：`242796268e1c2db24ead96afd26109e720c1447a`。
- 最新 Actions Run #94：`46443900498`。
- 截至本记录写入时：Run in_progress；DEV-A1 恢复、overlay 应用、迁移测试、Android SDK准备均成功；Room Schema生成步骤正在执行。Kotlin单测、Release compile、patch round-trip、ZIP/SHA及Artifact上传尚未完成。
- Run #93（`46443833546`）因并发策略取消，不作为通过或失败证据。
- Run #94 结果未出前，不得声称四种协议测试通过。

## 6. 状态边界

- APP 候选代码：已编码，等待最新 CI 完整验证。
- Room Schema/Kotlin/Release compile：Run #94 进行中。
- DEV-A2 source ZIP/PATCH：Run #94 尚未完成生成与上传；不得宣称新交付包已产生。
- APK/签名/真机：未生成、未验证。
- Worker API/真实 D1/Cloudflare：未连接、未执行、未部署。
- H1/H2/H3 canonicalization：仍未双端冻结；不生成 hash、不接 H2 ACK、不启用 H3 cleanup。
- Snapshot Apply Planner 仍只是纯内存计划，不写 Room、不删除节点、不ACK。

## 7. 回滚与下一步

回滚方式：丢弃 APP 候选分支本批 overlay/workflow commits，从已校验 DEV-A1 Artifact 重新构建；不修改 main、原始 6.00.50 或 DEV-A1 历史工件。

下一步唯一首要任务：核验 Run #94 的完整 job/step/log/XML。若四种协议正向解析通过，再检查 Release compile 与 patch/source ZIP round-trip；若失败，按 XML 中第一个真实异常修复，不跳过失败测试、不把 scheme-only 断言替代实际解析。
