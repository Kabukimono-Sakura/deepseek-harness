# Deepseek Harness · 多端 AI 伙伴

以 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 为底座，逐步接入个人 QQ、微信公众号、Windows 桌宠、Bilibili 内容和直播弹幕。这是独立集成项目，不是 DeepSeek 官方仓库。

默认使用 DeepSeek 官方 API；Codex ChatGPT 登录与 GitHub Copilot 登录作为后续可切换后端。模型在云端运行，本机无需下载模型权重。

## 当前进度

- 已实现 OneBot 11 文本消息校验、白名单、群聊提及检查、会话隔离和安全回复构造。
- 已提供 DSH 独立安装、项目内数据目录、环境诊断，以及 Windows/Linux CI。
- 已实现本地 CLI 会话桥接、同会话串行处理和 DSH 历史恢复入口，见[本地对话说明](docs/wiki/Local-chat.md)。
- 已通过真实 DeepSeek API 对话和进程重启后的历史恢复验收；已接入桌宠状态与回复显示，见[桌宠说明](docs/wiki/Desktop-pet.md)。
- 已实现 QQ WebSocket 传输、账号核验、SQLite 队列、去重和断线恢复；2026-10-29 已通过真实私聊收发与测试词回忆验收，见[个人 QQ 说明](docs/wiki/Personal-QQ.md)。群聊尚未启用或实测。
- 已加入微信公众号公开写稿、版本审核和官方草稿箱工具；凭证与草稿读取已实测，文章上传按每次人工审核执行。个人主体通过微信后台人工发表，见[公众号说明](docs/wiki/WeChat-Official-Account.md)。
- 个人 UP 主可从 Windows 控制面板进入 B 站个人空间、个人资料和创作中心。账号操作由你在官网完成。[B 站账号接入说明](docs/wiki/Bilibili.md)
- 已加入可选 QQ 伙伴模式：私有人设、分条气泡、旧聊天检索、表情目录、图片理解和主动聊天调度，见[伙伴行为说明](docs/wiki/Companion.md)。具体兴趣的自主浏览工具仍待实现。
- QQ 表情候选已纳入原有图库、Microsoft Fluent Emoji 与 Google Noto Emoji。新增 205 张可选图片，来源、授权和固定版本见[表情素材说明](assets/stickers/README.md)。

## 开发

本机可直接双击 `D:\Deepseek Harness\Deepseek Harness.exe`，用简易面板开关 QQ 聊天与桌宠、扫码登录、查看日志。关闭面板不会停止后台服务，详见[控制面板说明](docs/wiki/Control-panel.md)。

主人 QQ 可使用实际安装的 DeepSeek Harness Desktop 执行电脑任务，并同步桌宠状态与公众号处理记录，配置与边界见[统一 Desktop 接入](docs/wiki/Unified-Desktop.md)。

需要 Node.js >=24.9 和 npm。普通测试无需安装 DSH，也无需账号凭据。

```sh
npm ci
npm run check
npm run doctor
```

Windows 开发机在 `D:\Deepseek Harness` 中提供便携 Node，可使用：

```powershell
.\scripts\dev.ps1 ci
.\scripts\dev.ps1 run check
.\scripts\dev.ps1 run doctor
```

安装并启动 DSH Web：

```sh
npm run runtime:install
npm run dsh
```

本机 Windows 可直接运行 `.\.tools\node\node.exe scripts/dsh.mjs web --no-open --host 127.0.0.1 --port 3847`。首次启动可能较慢。API Key 只放在本机 `.env`，格式见 [.env.example](.env.example)，不要放入 Issue 或提交到 Git。

项目运行数据分别位于 `.dsh/`、`.runtime/`、`data/`、`.cache/`、`tmp/`；便携 Node 位于 `.tools/`。这些目录不上传 GitHub。参考 PDF 和早期机器环境调研也只保留在本机。

## 项目管理

- [实施计划与验收条件](plan.md)
- [Wiki 文档入口](docs/wiki/Home.md)
- [架构](docs/wiki/Architecture.md) · [开发](docs/wiki/Development.md) · [测试](docs/wiki/Testing.md)
- [配置草案](config/prototype.example.json) · [贡献说明](CONTRIBUTING.md)

使用 GitHub Issues、Milestones 和状态标签跟踪迭代。CI 自动检查代码；部署目标与账号尚未配置，因此没有自动部署线上服务。
