# Windows control panel

Open **DeepSeek Harness 控制面板** on the desktop, or run `Deepseek Harness.exe` in the project root. The shortcut and system tray use the same fish icon. Opening the shortcut again restores the existing window.

| Control | Behavior |
|---|---|
| 启用 QQ | Starts NapCat if needed and enables the QQ conversation bridge |
| 停用 QQ | Gracefully stops automatic replies and proactive contact; preserves NapCat login |
| 扫码登录 | Opens a temporary local page showing NapCat's current login QR code |
| 打开桌宠 / 关闭桌宠 | Starts the display host as needed and switches the main pet's desktop visibility |
| 全部启用 / 全部停用 | Applies the QQ and pet controls together |
| 日志中心 | Browse current and archived logs by service, file, severity and keyword |
| 打开项目目录 | Opens the project root in Explorer |
| 退出面板 | Exits only the panel; background services keep their current state |

Closing the window with X hides it in the system tray. Double-click the tray icon to restore it. 运行总览 shows the QQ bridge, NapCat and account verification, desktop pet visibility, and Desktop bridge health. The account summary shows the last four digits. Complete phone login on the phone.

QQ shutdown waits for the current reply generation to finish safely. Pending unsent output stays in the existing durable queue. Disabling desktop display keeps the DSH host in standby so it can be shown again quickly. The panel does not install a Windows startup service.

The executable is a small .NET Framework Windows Forms launcher. Keep it in the project root: it uses the existing portable Node, scripts, private configuration and runtimes next to it. Copying just this EXE to a different computer is not a complete installation. No additional model runtime or model weights are bundled into the EXE.

## Build and verification

```powershell
.\scripts\build-panel.ps1
```

The build uses the Windows .NET Framework compiler already installed on the machine and requests ordinary user privileges. The generated root EXE is ignored by Git; source and manifest are versioned under `src/panel`.

Windows CI compiles the panel and runs `--self-test`. Node tests cover service-state mapping, unsupported commands, recycled PID identity and log retention. For a local visual check, run `--self-test --capture` to render both pages into `tmp/`.

CLI equivalents, useful for diagnosis:

```powershell
.\.tools\node\node.exe scripts/dashboard.mjs status
.\.tools\node\node.exe scripts/dashboard.mjs qq-start
.\.tools\node\node.exe scripts/dashboard.mjs qq-stop
.\.tools\node\node.exe scripts/dashboard.mjs pet-start
.\.tools\node\node.exe scripts/dashboard.mjs pet-stop
```

## Logs

- New service launches write to `data/logs/{qq,napcat,pet,qq-login}/`, with separate `output.log` and `error.log` streams. Existing processes can continue writing to legacy `tmp/*.stdout.log` and `tmp/*.stderr.log` sources, which are marked 旧版 in the log viewer.
- Panel actions are recorded in `data/logs/panel/events.log` with a timestamp, severity, operation code, result and duration. Action arguments, authentication URLs, and QQ replies stay out of this action log. Routine status polling produces no action entries.
- Once a service stream reaches 8 MiB it rolls over on the next launch if the file can be moved. The panel action log rolls over on write. The five newest archives per stream are retained. Active service streams may exceed the threshold while a process holds the file open.
- Use 实时跟随 to toggle automatic refresh, double-click a row for its full text, or copy selected rows. The viewer reads at most the last 640 KiB and 3,500 lines per file. Open 日志目录 to access an entire file. Raw service logs may contain account information or operational details, so review before sharing.

The login page now uses live NapCat status and QR generation instead of the cached PNG. It automatically renews a waiting code after 90 seconds and offers “重新生成二维码”. Reopening login reuses the active viewer to avoid competing refreshes. On service errors the old QR is hidden; successful login is shown on the page.

## Verified account and greeting test

The panel shows whether the conversation service is enabled and the verified logged-in QQ account. The expected account comes from private `config/local.json`. A watchdog checks NapCat every two seconds while the bridge runs; the login page and panel also verify the account. Incorrect accounts cannot pass OneBot account verification. On mismatch the guard verifies the identity of this project's recorded NapCat PID, exits that process tree, and records a persistent panel warning. This closes the project's QQ session, not the user's separate QQ client or phone. If process identity or termination cannot be confirmed, the panel reports failure rather than claiming logout. A correct subsequent login clears the warning.

“测试打招呼” is enabled only when the bridge is connected and the account matches. It queues a nonce-bound, expiring request to the bridge, generates a normal DeepSeek greeting and sends it only to the configured owner. The panel waits for a successful QQ message receipt before reporting success. Failed or unknown delivery is shown as such, without automatic replay. Contact-side receipt and actual wrong-account login still require manual live acceptance; automated tests use fake accounts and transports.
