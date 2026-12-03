# Usage Widget for Claude

A small, always-on-top Windows widget that shows your **Claude Pro/Max session (5-hour) and weekly usage**, with reset countdowns, so you don't have to keep opening the usage page.

> **Unofficial.** This project is not affiliated with, endorsed by, or supported by Anthropic. "Claude" is a trademark of Anthropic, PBC.

<p>
  <img src="docs/widget.png" alt="Widget showing session 42% (green, resets in 2h 15m) and weekly 78% (amber, resets in 3d 8h)" width="360">
  &nbsp;
  <img src="docs/widget-stale.png" alt="Widget showing session 93% in red and a Stale warning because Anthropic could not be reached" width="360">
</p>

## Download

Get the installer from the **[latest release](https://github.com/IqbalSHD/usage-widget-for-claude/releases/latest)** (`usage-widget-for-claude-setup-<version>.exe`). After installing, open **Usage Widget for Claude** from the Start menu.

The installer is **not code-signed** yet, so Windows SmartScreen will show "Windows protected your PC". Choose **More info → Run anyway** only if you trust this source. Every release is built from this repository's source by [GitHub Actions](.github/workflows/release.yml), and each release lists the SHA-256 checksum of the installer so you can verify it:

```powershell
Get-FileHash .\usage-widget-for-claude-setup-<version>.exe -Algorithm SHA256
```

## Requirements

- Windows 10 or 11.
- **Claude Code installed and signed in on Windows** with the Claude account you want to watch. The widget reuses that login; it never asks for a password. Use the standalone Claude Code ([install guide](https://code.claude.com/docs/en/setup)): the copy built into the Claude desktop app doesn't keep a login the widget can read. A login that exists only inside WSL is not detected.
- A Claude subscription that has session/weekly limits (Pro or Max).

Tested on Windows 11 with a Pro plan and three monitors. Not yet tested on Windows 10, Max or Team plans, or with display scaling above 100%. Reports are welcome.

## Features

- **Session and weekly usage** as percentages, with reset countdowns (`Resets in 2h 15m`).
- **Last updated** time, and a clear **Stale** label with the reason when a refresh fails. The last good values stay visible.
- **Colours:** green below 75%, amber from 75%, red from 90%.
- **Windows notifications** when usage crosses 75% and 90%, once per threshold per reset period.
- **Always on top**, draggable across monitors, **remembers its position**, and moves back on screen if a monitor is disconnected.
- **Tray icon** (no taskbar button): Show/Hide, Refresh now, Start with Windows (off by default), Quit.
- Refreshes every 5 minutes, plus a Refresh button.
- **Sign in button** when Claude Code is signed out or its login expired. It opens Claude Code's own sign-in (`claude auth login`) and updates by itself once you're signed in.

## Why this one?

Several Claude usage monitors exist. This one is built around three things:

1. **Small enough to audit.** About 900 lines of plain JavaScript, HTML and CSS, **zero runtime dependencies**, no update checks, no telemetry. You can read all of it in 15 minutes before trusting it with your login.
2. **Never shows a guessed number.** Missing data shows as `--`, not 0%. Old data is labelled Stale. A passed reset time shows "awaiting update" instead of pretending usage reset. Unexpected responses are rejected, not guessed at.
3. **Built for multiple monitors.** Saves its position per drag, restores it on start, and rescues itself if that monitor is gone.

## How it works and privacy

The widget reads the OAuth access token that Claude Code saves in `%USERPROFILE%\.claude\.credentials.json` (or `%CLAUDE_CONFIG_DIR%`), and asks `api.anthropic.com/api/oauth/usage` for the same figures shown on Claude's usage page.

- The token is sent **only to `api.anthropic.com`**, over HTTPS. Nothing is sent anywhere else.
- The token is **never stored, logged or modified** by the widget. The Sign in button only starts Claude Code's own `claude auth login` in a new window; Claude Code handles the browser sign-in and saves the login itself. Only the window position, the last usage values and alert state are saved, in `%APPDATA%\usage-widget-for-claude\settings.json`.
- Usage limits are shared across claude.ai, Claude Code and the desktop apps, so the numbers include all of them.

See [docs/DESIGN.md](docs/DESIGN.md) for the full rules and architecture, and [SECURITY.md](SECURITY.md) to report a security problem.

> [!WARNING]
> The usage endpoint is **undocumented**. Anthropic may change or remove it at any time, and the widget will then show an error until it is updated. This tool reuses Claude Code's login in a third-party app; review [Anthropic's terms](https://www.anthropic.com/legal/consumer-terms) and use it at your own risk.

## Troubleshooting

| Message | What to do |
|---|---|
| **Claude login expired…** | Normal after the PC has been idle. Claude Code renews its login only while it runs, and the widget deliberately never touches Claude Code's credentials. Start Claude Code, then click Refresh. If it persists, click **Sign in**. |
| **Claude Code is not signed in / is signed out on Windows** | Click **Sign in** and finish in the browser; the widget refreshes by itself. If Claude Code isn't installed, the button opens the install guide. Without the button: run `claude auth login` in a terminal, then click Refresh. If this keeps coming back, check that you use the standalone Claude Code, not only the desktop app. |
| **Anthropic rate limited requests** | The widget waits at least 5 minutes (longer if Anthropic asks) and retries by itself. |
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
