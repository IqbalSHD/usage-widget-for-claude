# Security

This widget handles your Claude login token, so it's built to keep the token's exposure as small as possible.

## What the widget does with your login

- It reads the OAuth access token from Claude Code's `.credentials.json` (in `%CLAUDE_CONFIG_DIR%` or `%USERPROFILE%\.claude`).
- It reads the file fresh for every request and keeps the token in memory only for that request.
- It sends the token **only** to `https://api.anthropic.com/api/oauth/usage`, over HTTPS. Redirects are not followed.
- It **never** writes, logs, refreshes or modifies the token or Claude Code's credential file.
- It can open the credential file for you, only when you click the login file icon and then confirm the warning. The file opens in the program Windows uses for `.json` files. The page that draws the widget never receives the file's path or contents.
- It makes no other network requests: no telemetry, analytics or update checks.
- The page that draws the widget runs sandboxed, with no Node.js access and a Content Security Policy that blocks all network connections.

The code that touches the token is in [`src/usage.js`](src/usage.js). It's short; please read it.

## Reporting a vulnerability

Please **do not open a public issue** for a security problem. Use GitHub's private reporting instead: **Security → Report a vulnerability** on this repository.

Include the steps to reproduce and the version you tested. You should get a reply within 7 days.

**Never include your token**, `.credentials.json`, or an `Authorization` header in any report, issue or screenshot. If you think your token was exposed, sign out of Claude Code and sign in again to replace it.

## Supported versions

Only the latest release gets fixes.
