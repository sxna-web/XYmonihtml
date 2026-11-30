# 2026-12-01 会话记录｜第772批 H1 双端Canonicalizer与Unicode空白一致性验收

## 1. 批次与候选分支

- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-772
- APP候选分支：`feature/starjump-app-dev-a2-rebuild`
- APP最终HEAD：`976e91ff1f074ae6011df16d95ed1189f0e38f6f`
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker最终HEAD：`6abd6241b7310377bd43d091b2a6b79b9b0a9a3e`
- 主分支仍只接收协议/报告/进度文档和已验证向量，不合并候选业务代码。

## 2. 本批实际改动

### APP
- 新增纯Kotlin `StarJumpH1Canonicalizer.kt`，构造domain/version root envelope、白名单字段、按ID排序、检查ID重复/跨admin/数字范围/Unicode/URI空白；只返回canonical bytes和SHA工具，不写Room、不发网络、不ACK。
- 为Kotlin/ECMAScript空白判断一致性，新增显式ECMAScript WhiteSpace + LineTerminator codepoint set，替代H1名称/URI门禁的`isNotBlank/isWhitespace`。
- 测试新增H1-06/H1-07 golden bytes/SHA、missing/null、empty/null、Unicode/JCS转义、非法surrogate、ID和身份拒绝、U+FEFF/U+00A0空白测试。

### Worker
- 新增纯ES module `app-groups-h1-canonicalizer.mjs`，独立实现白名单投影、ASCII ID数组排序、safe integer、字符串/Unicode和SHA-256。
- 新增Node tests，覆盖H1-06/H1-07 golden bytes、root/group/node键白名单、unknown field projection、missing/null、empty/null、Unicode、safe integer、非法/重复ID、admin scope、surrogate和Unicode空白。

## 3. H1-06/H1-07结果

- 两向量同一业务数据，只改变groups/nodes/card_ids/entitlement_ids输入顺序。
- canonical bytes 930 bytes（hex 1860 chars），APP/Worker输出完全相同。
- SHA-256：`832bc9d048c84b04dc95d424c188729bb52d2fbb778d9b9d72cf35b302946290`。
- 两向量状态`verified`，canonicalization_version=`h1-jcs-v1`。
- Worker evidence commit `6abd6241b7310377bd43d091b2a6b79b9b0a9a3e`；APP evidence commit `976e91ff1f074ae6011df16d95ed1189f0e38f6f`。
- H1-06 fixture evidence update `a3281556188f5de5ccca05fbcefedb630996b540`；H1-07 fixture evidence update `6563a5e38b63577530af9a1e9bd3fca44eeb20d8`。

## 4. CI最终证据

- APP Run #118 `46462413766` / Job `142002106761` SUCCESS；JUnit 55/55，0 failures/errors/skipped：Catalog24、H1Canonicalizer8、RemoteParser10、SnapshotPlanner13；Release Kotlin compile-only、Room schema generation、patch apply-check/apply/round-trip、ZIP/SHA、Artifact upload均成功。
- Worker Run #54 `46462422797` / Job `142001956314` SUCCESS；H1 canonicalizer 11/11，0 failures/cancelled/skipped；Worker adapter、handler integration、SQLite local compatibility suites成功。
- 主分支Schema/fixture Runs #47 `46463465755`、#48 `46463642396` SUCCESS；向量schema、fixture及负向验证均通过。
- APP Candidate Artifact `15399922424`，2,308,312 bytes，digest `eadac35a21a5ead7ba01178d1d7a4edf7009b8891cee6d37d59c1fa32508fe06`。
- 内层source ZIP 2,417,736 bytes，SHA `35fe6b4fb66287c66b4a5cbec1ff325972aa5523f0eea10ab8566e8d5a5d6c97`；patch 140,249 bytes，SHA `45b58197e70cdbb3d1b527d727591dd2ee08f8835ddacd0f5f8abde97e87bb71`。
- Test reports Artifact `15400330404`，6,457 bytes。
- Artifact仅是源码ZIP+patch+checksums，不是APK。

## 5. 重要审计结论

- APP API `StarJumpApi.kt`的groups()/acknowledge()与`StarJumpSnapshotApplyPlanner.kt`均未调用H1 canonicalizer。
- Worker `Worker.js`未调用`canonicalizeH1Catalog`；纯模块目前不改变生产API response/ACK。
- 因此当前证据只证明独立纯函数和H1-06/07跨端bytes一致，不证明完整业务调用链、Room原子事务、ACK、真实D1或生产。
- H1-01..05仍pending；H1 profile NOT FROZEN；H2不启动；H3 cleanup BLOCKED。

## 6. 下一批

第773批优先补齐H1-01..05逐项双端golden bytes与边界覆盖：MAX_SAFE合法上界、port null/1/65535、FREE、NFD/NFC、percent-encoded URI、unknown fields等。先比较bytes，再比较SHA。全部向量和业务调用链审计完成前不冻结H1、不写Room、不创建H2 receipt、不ACK、不做H3 cleanup。

安全边界不变：真实D1 default-deny；不执行生产SQL/PRAGMA/DDL/DML、不读Secrets、不部署、不merge/cherry-pick。


## 归档索引最终提交

- 总进度最终更新commit：`fdf2283ca239df3dc8cfa090c11a4aa8a43cfd4e`。
- 最新AI接手卡最终更新commit：`9aa87ef2bbc4540ef4ad9374e4b913645e338337`。
- H1实施契约最终更新commit：`46d48442842c13d9aa6318c18bf2157840edc8b8`。
