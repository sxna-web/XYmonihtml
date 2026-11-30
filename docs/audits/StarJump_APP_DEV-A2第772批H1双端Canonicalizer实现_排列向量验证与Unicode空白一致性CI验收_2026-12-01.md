# 第772批｜H1双端Canonicalizer实现、排列向量验证与Unicode空白一致性CI验收

日期：2026-12-01（Asia/Shanghai）  
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-772  
状态：PURE_CANONICALIZERS_IMPLEMENTED / H1-06-07_VERIFIED / H1_PROFILE_NOT_FROZEN

## 1. 本批范围

在第771批H1实施契约候选基础上：
1. APP与Worker分别实现纯函数H1/JCS canonicalizer。
2. 为同一业务数据、不同数组输入顺序建立真正成对向量H1-06/H1-07。
3. 用同一expected canonical bytes与SHA验证两端独立输出。
4. 审计并修复Kotlin/ECMAScript Unicode空白语义差异。
5. 验证APP DEV-A2 workflow的source/test/resource staging、Release compile、patch round-trip和Artifact。

不接入Groups API/ACK业务链，不写Room，不调用真实Worker API，不连接真实D1，不执行生产SQL/PRAGMA/DDL/DML，不读Secrets，不部署，不merge/cherry-pick。

## 2. 分支与候选HEAD

- APP分支：`feature/starjump-app-dev-a2-rebuild`
- APP最终验收HEAD：`976e91ff1f074ae6011df16d95ed1189f0e38f6f`
- Worker分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker最终验收HEAD：`6abd6241b7310377bd43d091b2a6b79b9b0a9a3e`
- 主分支：`main`

核心源码：
- APP `StarJumpH1Canonicalizer.kt`：纯Kotlin；源码最新修复commit `5bbc526b5af672ef59fb07b521a19d1ddbe40996`。
- APP测试 `StarJumpH1CanonicalizerTest.kt`：最终commit `976e91ff1f074ae6011df16d95ed1189f0e38f6f`。
- Worker `app-groups-h1-canonicalizer.mjs`：纯ES module；实现commit `96207ebc65a6ed2105e650990972e0aec5e1ea6f`。
- Worker测试 `app-groups-h1-canonicalizer.test.mjs`：最终commit `6abd6241b7310377bd43d091b2a6b79b9b0a9a3e`。

## 3. 双端H1-06/H1-07排列向量结果

H1-06/H1-07输入语义完全相同，仅groups、nodes、card_ids、entitlement_ids数组顺序反转。

两端独立生成的canonical bytes均为930 bytes（hex 1860字符），完全相同；SHA-256均为：

`832bc9d048c84b04dc95d424c188729bb52d2fbb778d9b9d72cf35b302946290`

两向量状态：`verified`；版本：`h1-jcs-v1`。expected_canonical_bytes_hex与expected_sha256相同。

Worker证据：
- Run #52：`46460436546` / Job `141994866238` SUCCESS，H1 canonicalizer 10/10。
- Run #54：`46462422797` / Job `142001956314` SUCCESS，新增Unicode空白用例后H1 canonicalizer 11/11，0 fail/cancel/skip。
- Worker H1测试输出直接打印H1-06/H1-07 canonical bytes hex和SHA；两者完全相同。

APP证据：
- Run #115：`46460487997` / Job `141995148989` SUCCESS，JUnit 54/54。
- Run #118：`46462413766` / Job `142002106761` SUCCESS，JUnit 55/55：
  - CatalogV2 24
  - H1Canonicalizer 8
  - RemoteNodeParser 10
  - SnapshotApplyPlanner 13
  - 0 failures / 0 errors / 0 skipped
- Release Kotlin compile-only成功；Room schema生成成功；patch apply-check/apply/round-trip成功；source ZIP完整性与SHA校验成功。

主分支向量证据已更新到最终测试commit：
- H1-06 evidence update commit：`a3281556188f5de5ccca05fbcefedb630996b540`
- H1-07 evidence update commit：`6563a5e38b63577530af9a1e9bd3fca44eeb20d8`

## 4. Unicode空白跨运行时差异修复

审计发现Kotlin `Char.isWhitespace/isNotBlank` 与ECMAScript `trim()/\\s` 对U+FEFF等码点的处理可能不同，若不统一会导致同一输入在APP与Worker一端拒绝、一端接受。

修复：
- APP新增明确的ECMAScript WhiteSpace + LineTerminator码点集合判断，替代`isNotBlank/isWhitespace`用于H1名称和URI空白门禁。
- Worker沿用ECMAScript `trim()`/`\\s`语义。
- APP/Worker都测试U+FEFF、U+00A0名称空白拒绝和URI空白拒绝。
- 首轮测试源码曾误将转义写成字面反斜线-u，复核源码后已改为真实Unicode码点；最终Run #54/#118均执行正确测试并通过。

主profile已明确一致集合：U+0009..U+000D、U+0020、U+00A0、U+1680、U+2000..U+200A、U+2028、U+2029、U+202F、U+205F、U+3000、U+FEFF。

Profile修订commit：`565b47fdef4c7c405630c0370406858f3ef09b28`。

## 5. APP DEV-A2源码Artifact验收

Run #118产物：
- Candidate Artifact ID：`15399922424`
- Artifact size：2,308,312 bytes
- Artifact digest：`sha256:eadac35a21a5ead7ba01178d1d7a4edf7009b8891cee6d37d59c1fa32508fe06`
- 内层source ZIP：2,417,736 bytes；SHA-256 `35fe6b4fb66287c66b4a5cbec1ff325972aa5523f0eea10ab8566e8d5a5d6c97`
- Patch：140,249 bytes；SHA-256 `45b58197e70cdbb3d1b527d727591dd2ee08f8835ddacd0f5f8abde97e87bb71`
- Test report Artifact ID：`15400330404`；size 6,457 bytes；digest `sha256:9fc34fc2ea00a398ad726ab24ecb7c989b4c79269048aaf00c8c1a9fa038ab69`

已下载Artifact本体复核：
- 外层zip结构3文件（source ZIP、patch、SHA256SUMS）；
- 内层source ZIP `unzip -t`无错误；
- SHA256SUMS中的source ZIP与patch均复核OK；
- source ZIP包含`StarJumpH1Canonicalizer.kt`、`StarJumpH1CanonicalizerTest.kt`、H1-06/H1-07资源文件。
- 该Artifact仅为DEV-A2候选源码ZIP+patch+checksums，不是APK。

## 6. 当前仍未完成 / 不得误判

1. H1-01..H1-05仍为`pending_cross_implementation`，尚未各自补齐双端golden canonical bytes与SHA证据。
2. 目前H1-06/H1-07只证明排列不变性；不能据此宣布所有H1边界都已互操作。
3. MAX_SAFE_INTEGER合法上界、port null/1/65535边界、FREE组、NFD/NFC、percent-encoded URI等仍需完整双端fixture/bytes证据。
4. APP `StarJumpApi.kt`的groups()/acknowledge()与`StarJumpSnapshotApplyPlanner`尚未调用H1 canonicalizer；APP无Groups snapshot -> Planner -> Room单事务 -> H2 receipt/outbox -> ACK完整业务链。
5. Worker `Worker.js`尚未调用独立H1 canonicalizer；Worker API response/ACK仍未因本批改变。
6. H1 profile整体仍`CANDIDATE / NOT FROZEN`；H2不得启动；H3 cleanup仍BLOCKED。

## 7. 下一步唯一主线

第773批：
- 为H1-01..05逐项补齐APP/Worker相同语义输入、独立canonical bytes输出与逐字节比较；
- 增加MAX_SAFE_INTEGER合法上界、port null/边界、FREE、NFD/NFC、URI percent-encoding与未知字段等明确覆盖；
- 将空白码点一致性规则作为两端固定测试；
- 在H1所有向量与调用链审计通过前，不冻结H1、不写Room、不创建H2 receipt、不ACK、不做H3 cleanup。

永久安全边界：真实D1 default-deny；不执行生产SQL/PRAGMA/DDL/DML、不读Secrets、不部署、不merge/cherry-pick。用户无需下载或上传本批文件。


## 8. 主分支文档/fixture验证与归档

- 主分支Schema/fixture Run #47 `46463465755` SUCCESS（向量证据刷新后）；Run #48 `46463642396` SUCCESS（H1实现状态契约补充后）。
- 第772批报告commit：`97cea69bea8b346df1ba00e3b59279cc8ee7b90e`。
- 第772批会话commit：`dddbc6f446d8b90c67d717aad18088c11134fcb5`。
- 总进度commit：`0ff9b636b379340adc0f1fb64fb3240bf335e467`。
- 最新AI接手卡commit：`f98b91d2870fd2de1162948f0b900b8213bb9bbc`。
- H1实施契约状态补充commit：`f910f352c3613c36dba2303ea45308aec2c45ad1`。


## 归档索引最终提交

- 总进度最终更新commit：`fdf2283ca239df3dc8cfa090c11a4aa8a43cfd4e`。
- 最新AI接手卡最终更新commit：`9aa87ef2bbc4540ef4ad9374e4b913645e338337`。
- H1实施契约最终更新commit：`46d48442842c13d9aa6318c18bf2157840edc8b8`。
