# Design notes

This document explains how the widget works and the rules it follows. It's for contributors and for anyone who wants to check the code before trusting it with their Claude login.

## Goals

- Show the Claude subscription **session** (5-hour) and **weekly** usage percentages and reset countdowns, without opening a browser.
- Stay small, always on top, and movable across multiple monitors.
- **Never show a wrong number silently.** Missing, invalid or old data must look different from real data.
- Keep the code small enough to read in one sitting, with no runtime dependencies and no network traffic except to Anthropic.

### Not goals

- API (pay-per-token) billing or cost tracking.
- Usage history or charts.
- Multiple accounts.
- macOS or Linux.
- Any server, telemetry, analytics or update check run by this project.

## Data source

The widget calls `GET https://api.anthropic.com/api/oauth/usage` with the OAuth access token that Claude Code saves in `.credentials.json`. It sends the headers `Authorization: Bearer <token>` and `anthropic-beta: oauth-2025-04-20`. The response includes `five_hour` and `seven_day` objects, each with `utilization` (a percentage) and `resets_at` (an ISO timestamp).

**This endpoint is undocumented.** Anthropic can change or remove it at any time. The parser therefore rejects anything it does not recognise instead of guessing.

Credential lookup order:

1. `%CLAUDE_CONFIG_DIR%\.credentials.json`, if that variable is set. It's treated as a single path.
2. `%USERPROFILE%\.claude\.credentials.json`.

A login stored only inside WSL is not found.

The token is read from disk for **every** request, held in memory only for that request, and sent only to `api.anthropic.com`. The widget never writes, refreshes or modifies Claude Code's credentials. Claude Code renews its token while it runs. After a long idle period the token can expire, and the widget then asks the user to open Claude Code.

A file with a `claudeAiOauth` entry but an empty `accessToken` is reported as `SIGNED_OUT`, not `NO_LOGIN`, so the user can tell "signed out" from "never set up". Login errors also carry `step`: `find` (no file, or it cannot be opened) or `key` (the file holds no usable token). The widget has no sign-in of its own: signing in is done in Claude Code.

## Architecture

One Electron app with three parts:

| Part | File | Responsibility |
|---|---|---|
| Main process | `src/main.js` | App lifecycle, single instance, window, tray, refresh timer, notifications, saved settings |
| | `src/usage.js` | Read the credential, call the endpoint, validate the response |
| | `src/steps.js` | Turn a refresh result into the marks of the workflow display |
| | `src/alerts.js` | Decide when a threshold notification is due |
| | `src/store.js` | Load, validate and atomically save non-secret settings |
| | `src/position.js` | Restore the window position, or move it back on screen if a monitor is gone |
| Preload | `src/preload.js` | Expose 7 narrow functions to the page: get state, refresh, hide, open or close the details, ask to open the login file, switch Start with Windows, subscribe |
| Renderer | `src/index.html`, `renderer.js`, `styles.css` | Draw the widget and the countdowns. No Node access, no network, no credentials |

### Electron security settings

- `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`.
- Strict Content Security Policy: local scripts and styles only, `connect-src 'none'`.
- Navigation and new windows are blocked.
- IPC handlers accept messages only from the widget's own main frame.
- The UI is loaded from packaged local files, never from a URL.

## Data model and display rules

Each period is either `null` (unavailable) or `{ percent, resetAt }`, where `resetAt` may be `null` (unknown).

- `null` is shown as `--` and "Usage unavailable". **It's never shown as 0%.**
- An unknown reset time is shown as "Reset unavailable". It's never invented.
- Percentages are stored exactly as received and **rounded only for display**. Colour and alerts use the same rounded number, so the colour always matches the number shown.
- Colours: green below 75%, amber 75–89%, red at 90% and above.
- When a countdown reaches zero before fresh data arrives, the widget shows "Reset passed; awaiting update". It doesn't assume usage went back to 0.
- Each bar has a **pace line** at the share of the period that has passed, counted back from the reset time: 5 hours for the session, 7 days for the week. A bar past the line means usage is ahead of an even pace. It's a fact about time, not a forecast. The line is hidden when the reset time is unknown or has passed, or is further away than the period is long, because then the position would be a guess. It moves every second with the countdown, also while the numbers are stale. Hovering the bar shows both numbers, for example "42% used after 55% of the 5 hours".

## Refresh rules

- Redraw the display every second; fetch usage every 5 minutes, plus a manual Refresh button and tray item. A redraw does not request new usage.
- Only one request at a time; a manual refresh during a request is ignored.
- 15-second timeout, 1 MB response limit, redirects are not followed.
- On HTTP 429, wait at least 5 minutes, doubling the minimum after each repeated rate limit up to 1 hour, or longer if the server's `Retry-After` asks for it. A successful refresh resets the backoff. Manual refreshes cannot bypass this wait.
- On any failure, keep the last good values, mark them **Stale**, and show the reason.
- Errors carry a `code` (`AUTH`, `RATE_LIMITED`, `NETWORK`, `HTTP`, `BAD_RESPONSE`, `NO_LOGIN`, `SIGNED_OUT`, `CREDENTIALS`). Logic branches on the code, never on message text.

## Details view

Closed, the widget shows only the session and weekly usage. The ▾ button opens the details below them: a drawing of the workflow, the same steps in words, the login folder, and a Start with Windows checkbox.

In the drawing, the widget sits between the login file and Anthropic, with one arrow per step: 1 look for the file, 2 get the key, 3 send the key, 4 get the usage. The widget icon is step 5, showing the result. Each mark is a symbol and a colour: ✓ `ok`, ✕ `fail`, ! `wait`, ○ `none` (not done).

| Result | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Success | ✓ | ✓ | ✓ | ✓ | ✓ |
| Login error with `step: find` | ✕ | ○ | ○ | ○ | ○ |
| Login error with `step: key` | ✓ | ✕ | ○ | ○ | ○ |
| `NETWORK` | ✓ | ✓ | ✕ | ○ | ○ |
| `AUTH`, `HTTP` | ✓ | ✓ | ✓ | ✕ | ○ |
| `RATE_LIMITED` | ✓ | ✓ | ✓ | ! | ○ |
| `BAD_RESPONSE` | ✓ | ✓ | ✓ | ✓ | ✕ |
| Any other error | ○ | ○ | ○ | ○ | ✕ |

- Steps 1 and 2 are one file read, and 3 and 4 are one request, so marks appear when a check finishes.
- Marks describe the last real attempt: they stay while refreshing and while waiting out a rate limit.
- The failed step's line becomes the problem and what to do (`failureNote`); later steps say "Not done". The footer then only says that the numbers are old.
- The folder line shows `%USERPROFILE%\.claude` or "custom folder", never the real path, plus when the file last changed.
- Clicking the login file icon asks for confirmation (Cancel is the default), then opens the file with `shell.openPath`. The path stays in the main process: the page sends only the request, with no argument.
- The cloud icon is generic on purpose; this project does not use Anthropic's logo.

## Alert rules

- Thresholds are 75% and 90%, checked only after a successful, valid refresh.
- A period is identified by its `resetAt` timestamp. Each threshold notifies **once per period**, even across app restarts.
- The first reading of a period sets a baseline and never notifies. The widget doesn't invent an earlier crossing.
- A jump across both thresholds sends one notification that mentions both.
- Without a valid future reset time, no alert is sent, because de-duplication would not be reliable.

## Saved settings

`%APPDATA%\usage-widget-for-claude\settings.json` holds the window position, whether the details are open, the last good usage values with their timestamp, and alert state. **No token is ever stored.** Saves are atomic: the file is written to a temp file, then renamed. Data is validated on load and on save.

If the file is damaged, it's renamed to `settings.json.bak` and the widget starts with defaults and shows a notice. If it exists but can't be read at all (for example, a permissions problem), the widget shows an error and exits rather than overwriting it.

## Window and tray

- Frameless, always on top, no taskbar button, not resizable by hand. 360×184 closed, 360×454 with the details open.
- If opening the details would pass the bottom of the screen, the window moves up. Closing moves it back, and only the closed position is saved. If you move it while open, the new place is kept.
- Drag by the background or title; the buttons, bars, status text, icons, arrows and folder line are not drag areas.
- The position is saved 500 ms after moving and on quit. On start, it's restored if at least 48×32 px of the widget would be visible on a connected monitor. Otherwise the widget goes to the top-right of the primary monitor.
- Tray menu: Show/Hide widget, Refresh now, Start with Windows (installed app only, off by default), Quit.
- Start with Windows is also a checkbox in the details. Windows holds the setting; the widget reads it from there, so switching it off in Task Manager shows as unticked.

## Tests

| Command | What it covers |
|---|---|
| `npm test` | Response parsing, error codes, signed-out detection, workflow marks, retry delays, alert rules, settings load/save/recovery, position restore, config consistency |
| `npm run smoke` | Starts the real Electron window with fake data: always-on-top, placement on every connected monitor, rounding, the pace line, stale display, opening and closing the details, that the login file opens only after a yes, the startup checkbox (with the Windows setting faked), every failure, that no text is cut off, hide |
| `node scripts/run-smoke.js live-smoke` | Makes one real request with the signed-in account and checks the token is not saved |
| `npm run screenshots` | Regenerates the README screenshots from fake data |

Tests never use a real token, except `live-smoke`, which reads it the same way the app does and never prints it.
