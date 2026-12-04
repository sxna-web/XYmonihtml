# 2026-12-04｜APP 6.00.93 补丁 08：节点页菜单重排与常用项高亮

- 批次：APP 6.00.93 patch 08（承接 01–07）
- 分支 `ai/app-693-ads`，提交 `2c010d4`
- 状态：构建 run15 SUCCESS，APK 已交付；未真机验证

## 1. 用户要求（原话要点）

- 「扫描二维码，从剪贴板导入放到它父页可以嘛？」
- 排序：网络连通性测试、从剪贴板导入、扫描二维码（前三项常用，建议浅色背景）→ 添加服务器配置（里面的不变）→ 后面正常排序。

## 2. 改动

| 文件 | 改动 |
|---|---|
| `res/menu/add_profile_menu.xml` | `action_connection_url_test`（网络连通性测试）、`action_import_clipboard`、`action_scan_qr_code` 移到 `action_add` 之前，顺序按用户要求；`action_add`（添加服务器配置）子菜单里移除这两项，其余条目与顺序不变；原靠后的 URL 测试项删除（避免重复 id） |
| `ui/ConfigurationFragment.kt` | 新增 `highlightCommonMenuItems(menu)`：给前三项标题套 `BackgroundColorSpan(0xFFEDE7F6)` 并在文字两侧加空格当内边距；`onViewCreated` 在 `inflateMenu` 后调用 |

## 3. 决策与限制

- 原生溢出菜单（Toolbar overflow）不支持逐行背景，只能用 title 的 Span 做浅色底；显示效果是文字后面的浅紫色块，不是整行卡片。若需要整行高亮，需要改成自定义弹层（成本更高，未做）。
- 两项是**移动**而非复制：添加服务器配置子菜单里不再有「扫描二维码 / 从剪贴板导入」，其余条目保持不变。若希望两处都保留，可改回复制。
- 事件处理沿用原 id（`action_scan_qr_code` / `action_import_clipboard`），没有改业务逻辑。

## 4. 验证

- ZIP + `01..08` 顺序应用成功；08 单独 `patch --fuzz=0` 零偏移。
- 构建 run `47357311368`（run15，head `2c010d4`）Build + Sign 全 success。
- 产物：`starjump-6.00.93-dev-a2-run15-arm64-v8a.apk`，17,212,096 bytes，SHA-256 `a9414e0c1b4b23ba2ec68a332d795f31dc857dce846976174c676e104144493f`。
- 交付：手机 `Download/DSH-Go/starjump-6.00.93-menu.apk`；`artifacts/starjump-693` 分支同步。
- 未执行：真机查看菜单顺序与浅色底的实际观感。

## 5. 回滚

删除 `app/versions/6.00.93/patches/08-menu-order-highlight.patch` 重新构建即回到 01–07。

## 6. 下一步

真机确认：三项顺序与浅色底；添加服务器配置子菜单剩余的条目；若需要整行高亮或两处都保留，再开小补丁。
