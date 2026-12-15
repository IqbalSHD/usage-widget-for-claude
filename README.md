# Usage Widget for Claude

A small, always-on-top Windows widget that shows your **Claude Pro/Max session (5-hour) and weekly usage**, with reset countdowns, so you don't have to keep opening the usage page.

> **Unofficial.** This project is not affiliated with, endorsed by, or supported by Anthropic. "Claude" is a trademark of Anthropic, PBC.

<p>
  <img src="docs/widget.png" alt="Closed widget showing session 42% (green, resets in 2h 15m, bar short of the pace line) and weekly 78% (amber, resets in 3d 8h, bar past the pace line)" width="360">
  &nbsp;
  <img src="docs/widget-stale.png" alt="Closed widget showing session 93% in red and a Stale warning that Anthropic could not be reached" width="360">
</p>

Press **▾** to see where the numbers come from:

<p>
  <img src="docs/widget-details.png" alt="Open widget showing the login file, widget and Anthropic with arrows, and five steps explained and marked as working" width="360">
</p>

## Download

Get the installer from the **[latest release](https://github.com/IqbalSHD/usage-widget-for-claude/releases/latest)** (`usage-widget-for-claude-setup-<version>.exe`). After installing, open **Usage Widget for Claude** from the Start menu.

The installer is **not code-signed** yet, so Windows SmartScreen will show "Windows protected your PC". Choose **More info → Run anyway** only if you trust this source. Every release is built from this repository's source by [GitHub Actions](.github/workflows/release.yml), and each release lists the SHA-256 checksum of the installer so you can verify it:

```powershell
Get-FileHash .\usage-widget-for-claude-setup-<version>.exe -Algorithm SHA256
```

## Requirements

- Windows 10 or 11.
- **Claude Code installed and signed in on Windows** with the Claude account you want to watch. The widget reuses that login; it never asks for a password. Use the standalone Claude Code ([install guide](https://code.claude.com/docs/en/setup)); the VS Code extension also appears to work (seen on one PC). The Claude desktop app alone may not be enough, because it keeps its own login. A login that exists only inside WSL is not detected.
- A Claude subscription that has session/weekly limits (Pro or Max).

Tested on Windows 11 with a Pro plan and three monitors. Not yet tested on Windows 10, Max or Team plans, or with display scaling above 100%. Reports are welcome.

## Features

- **Session and weekly usage** as percentages, with reset countdowns (`Resets in 2h 15m`).
- **Pace line** on each bar: how much of the 5 hours or 7 days has passed. If the bar reaches past the line, you are using the limit faster than an even pace. Hover the bar for the numbers.
- **Last updated** time, and a clear **Stale** label with the reason when a refresh fails. The last good values stay visible.
- **Details view (▾):** five steps in plain words, from your login file to Anthropic and back, showing which one failed (see [below](#reading-the-steps)). It shows which folder is read and when the file last changed. The widget remembers whether you left it open.
- **Open your login file** by clicking its icon in the details view. The widget asks first, because the file holds your login key.
- **Colours:** green below 75%, amber from 75%, red from 90%.
- **Windows notifications** when usage crosses 75% and 90%, once per threshold per reset period.
- **Always on top**, draggable across monitors, **remembers its position**, and moves back on screen if a monitor is disconnected.
- **Start with Windows**, off by default: tick the box at the bottom of the details view, or use the tray menu (installed app only).
- **Tray icon** (no taskbar button): Show/Hide, Refresh now, Start with Windows, Quit.
- Updates the display every second; fetches usage every 5 minutes, plus a Refresh button.

## Why this one?

Several Claude usage monitors exist. This one is built around three things:

1. **Small enough to audit.** About 1,200 lines of plain JavaScript, HTML and CSS, **zero runtime dependencies**, no update checks, no telemetry. You can read all of it in one sitting before trusting it with your login.
2. **Never shows a guessed number.** Missing data shows as `--`, not 0%. Old data is labelled Stale. A passed reset time shows "awaiting update" instead of pretending usage reset. Unexpected responses are rejected, not guessed at.
3. **Built for multiple monitors.** Saves its position per drag, restores it on start, and rescues itself if that monitor is gone.

## How it works and privacy

The widget reads the OAuth access token that Claude Code saves in `%USERPROFILE%\.claude\.credentials.json` (or `%CLAUDE_CONFIG_DIR%`), and asks `api.anthropic.com/api/oauth/usage` for the same figures shown on Claude's usage page.

- The token is sent **only to `api.anthropic.com`**, over HTTPS. Nothing is sent anywhere else.
- The token is **never stored, logged or modified** by the widget. Only the window position, the last usage values and alert state are saved, in `%APPDATA%\usage-widget-for-claude\settings.json`.
- If you click the login file icon and confirm, the file opens in the program Windows uses for `.json` files. What that program does with it is outside the widget's control.
- Usage limits are shared across claude.ai, Claude Code and the desktop apps, so the numbers include all of them.

See [docs/DESIGN.md](docs/DESIGN.md) for the full rules and architecture, and [SECURITY.md](SECURITY.md) to report a security problem.

> [!WARNING]
> The usage endpoint is **undocumented**. Anthropic may change or remove it at any time, and the widget will then show an error until it is updated. This tool reuses Claude Code's login in a third-party app; review [Anthropic's terms](https://www.anthropic.com/legal/consumer-terms) and use it at your own risk.

## Reading the steps

Press **▾**. The widget does the work in order, and marks each step: ✓ worked, ✕ failed, ! waiting, ○ not done. The failed step says what to do.

| Mark that is not ✓ | What it means |
|---|---|
| **1** look for the login file | No file, or it cannot be opened |
| **2** get the key from the file | No Claude login in it, signed out, or the file is damaged |
| **3** send the key to Anthropic | No connection: your internet or Anthropic, the widget cannot tell which |
| **4** get the usage back | The key was refused (usually an expired login), too many requests, or an error reply |
| **5** show it (widget icon) | The reply was not understood, or the widget itself has a fault |

## Troubleshooting

| Message | What to do |
|---|---|
| **Claude login expired…** | Normal after the PC has been idle. Claude Code renews its login only while it runs, and the widget deliberately never touches Claude Code's credentials. Start Claude Code, then click Refresh. If it persists, sign in again in Claude Code. |
| **No Claude login file / No Claude login in the file / signed out** | Sign in with Claude Code on Windows (not only in WSL), then click Refresh. If this keeps coming back, check that you sign in with the standalone Claude Code or the VS Code extension, not only the desktop app. |
| **Anthropic rate limited requests** | Anthropic has temporarily rejected requests, which can include requests from other clients. The widget keeps the last values and retries automatically, waiting at least 5 minutes and progressively longer after repeated rate limits (up to 1 hour, or longer if Anthropic asks). Avoid repeatedly restarting the widget or refreshing other usage monitors while waiting. |
| **Saved settings were damaged and have been reset** | The old file was kept as `settings.json.bak`. Only position, cached values and alert history were reset. |
| No notifications | Check Windows Settings → System → Notifications. Notifications work in the installed app, not reliably when run from source. |

## Build from source

Requires [Node.js](https://nodejs.org/) 20 or later.

```powershell
git clone https://github.com/IqbalSHD/usage-widget-for-claude.git
cd usage-widget-for-claude
npm ci
npm start          # run the widget
npm test           # unit tests
npm run smoke      # opens the real window with fake data
npm run dist       # build the installer into dist/
```

`node scripts/run-smoke.js live-smoke` makes one real request with your signed-in account, checks that the values are displayed, and checks that the token was not saved. `npm run screenshots` regenerates the images above.

## License

[MIT](LICENSE)
