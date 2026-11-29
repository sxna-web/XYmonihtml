# 第678批会话记录｜Worker49 APP Handler 凭证输入校验与日志路径审计

- 日期：2026-11-29
- 仓库：`sxna-web/XYmonihtml`
- Worker候选HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- 用户指令：继续推进星跃 APP 动态分组 A+B。

## 目标
审计 Groups legacy/V2、ACK、Links四个Handler的token输入、device_id校验、授权范围与日志路径，形成POST Body逐函数迁移清单。

## 实际执行
1. 读取AGENTS、README、功能基线、开发进度、最新接手卡、工具可靠性方案和第677批报告。
2. 读取Worker49当前Worker.js，定位四个Handler、entToken/verifyEntToken、requestId、通用错误处理和入口日志。
3. 确认四个Handler均从URL query读取device_id与重复token参数；token先经s(value,200)、filter、Set去重，再检查数量<=100。
4. 确认device_id先经s(raw,80)截断/trim，再正则验证，存在原始超长值被截断接受的输入规范问题。
5. 确认entToken为HMAC-SHA256后Base64URL无填充编码，生成token长度43字符。
6. 明确四类授权语义必须保留：Groups legacy至少一个匹配token；Groups V2完整token set；ACK允许历史/过期token只用于墓碑ACK scope；Links至少一个当前有效token且不读取FREE grants。
7. 检查可见日志路径：未发现四个Handler主动记录完整req.url或token原文；通用诊断日志使用requestId/错误类型。URL query仍有边缘/代理/客户端日志暴露风险，不能据此视为安全。
8. 形成逐Handler POST迁移清单和新增边界测试矩阵。

## 产物
- 审计报告：`docs/audits/StarJump_Worker49_APPHandler凭证输入校验与日志路径审计_第678批_2026-11-29.md`
- 会话记录：`docs/handoffs/sessions/2026-11-29-678-worker-app-handler-credential-audit.md`
- 同步更新开发进度与最新AI接手卡。

## 结论
- 发现H1：device_id截断后校验，应在新POST严格校验原始值。
- 发现H2：token数量在Set去重后检查，原始参数数量可超100，应先限原始数量。
- token建议按当前生成格式完整校验43位Base64URL；旧GET兼容行为待评估，不单方面收紧。
- 不得统一四类授权规则；特别是ACK过期token仅可墓碑ACK，Links不读取FREE grants。
- 新POST只读body，不fallback query；日志不得输出body/token/query。

## 验证状态
- 源码静态审计：完成。
- Node integration/syntax/新CI：未运行。
- APP Gradle/Room/真机：未运行。
- 真实D1/Worker runtime/Cloudflare访问日志/Staging/生产：未验证。
- 无业务代码、DDL/DML、Secrets/bindings、部署或merge变更。

## 下一步
审计全局入口和日志路径，确认没有其他完整URL/query凭证日志；核对测试夹具/文档中是否硬编码token query契约。DEV-A2本体可读前，不冻结双端DTO、不单边改Worker transport。
