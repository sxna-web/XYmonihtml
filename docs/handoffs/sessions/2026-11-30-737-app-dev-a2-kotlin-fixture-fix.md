# 第737批会话｜DEV-A2 Kotlin重复项测试夹具修复

日期：2026-11-30  
候选分支：`feature/starjump-app-dev-a2-rebuild`  
本批报告：`docs/audits/StarJump_APP_DEV-A2第737批Kotlin重复项测试夹具修复与重跑记录_2026-11-30.md`

## 起点
读取AGENTS、最新接手卡、功能基线、工具可靠性方案、总进度和第736批会话/实施计划。第736批候选HEAD为`a11e5423dbafd7b6b0677c0f1c17f4259707d56c`，Run `46370814201`已结束，不能沿用“queued/in progress”的旧状态。

## 实际核查
- Run `46370814201` FAIL，Job `141686980503`。
- DEV-A1恢复、overlay apply、Python测试、SDK、LibCore AAR、KSP及测试源码编译成功。
- JUnit 12项中2项失败，均是测试fixture构造错误，不是parser业务代码异常：重复catalog测试substring越界；重复node测试产生非法JSON。
- Kotlin测试报告Artifact `15354796870`，digest `bd8950a05111ed36f8424e8be8944c08430658d409f841067f05a27ece5342a1`。
- 后续release compile验收及源码ZIP/PATCH打包步骤未完成/被跳过。

## 修改与回读
仅修改候选overlay测试文件`app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/test/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogV2Test.kt`。
旧blob `97af5061de6b3c00614abf2c7d828789c10b85ed`；新blob `dfd910057ac5db57e47faf753bbd0892e94443e7`。
候选提交 `cf06a3176e6d9464290b6e8834aaa764cbdd0a31`。
重复catalog与重复node测试现通过Gson JsonParser解析合法fixture、deepCopy后插入重复对象，再序列化。GitHub回读已确认新blob SHA一致。

## 验证状态
push已触发候选workflow；新run ID/结果尚未回读，故测试修复仅为“已提交，待CI验证”。不得把Run 46370814201标记为通过。

## 未完成与限制
P1还未通过；Room exported schema/真实Room instrumentation、release compile、patch/ZIP round-trip、DEV-A2候选Artifact未完成。H1/H2/H3、原子快照/LKG、24小时清理、WorkManager/ACK、FREE/CARD/expiry与手动节点隔离未实现。
不连接真实D1、不执行SQL/PRAGMA/DDL/DML、不读取Secrets、不修改Worker/生产、不部署、不merge/cherry-pick。APP仍为6.00.50 DEV候选，非可发布APK。

## 下一步第一优先
获取push触发的新Actions run并检查JUnit 12项；如失败只按首个失败项修复。通过后完成Room/Roomigrant与release compile，再检查patch round-trip和ZIP新SHA。
