# OpenChamber Antigravity Quota Extension

An [OpenChamber](https://github.com/btriapitsyn/openchamber) quota provider extension (`provides: ["quota"]`) that surfaces **Google Antigravity** usage limits (Gemini Models and Claude/GPT models, 5-hour and weekly windows) directly in OpenChamber's Usage page, header bar, Work Status, and mobile views.

## How it works

OpenChamber natively supports external quota providers through its guest service API (`POST /quota`, `method: "usage.read"`).

This zero-dependency Node.js extension:
1. Starts on demand when OpenChamber refreshes usage (and shuts down automatically after 10 minutes of inactivity).
2. Runs `agy usage --json` locally using your existing Antigravity CLI session.
3. Maps the returned quota groups and buckets into OpenChamber's standard `5h` and `7d` usage windows:
   - **Summary windows** (`5h`, `7d`): highest usage across groups (shown in the header bar and summary card).
   - **Per-group breakdown** (`Gemini Models`, `Claude and GPT models`, etc.): individual `5h` and `7d` limits with reset countdowns.

## Requirements

- OpenChamber `>= 2.0.0`
- Node.js `>= 18.0.0`
- [`agy` CLI](https://antigravity.google) installed and authenticated (`agy usage --json` working on the OpenChamber host)

## Installation

### From GitHub (in OpenChamber UI)

1. Open **Settings → Extensions** in OpenChamber.
2. Click **Install extension** and paste this repository's URL.
3. Approve the `service` capability (`exec: ["agy"]`).
4. Open the **Usage** page — **Antigravity** (`ext-antigravity`) appears automatically alongside built-in providers.

### From a local path

1. Clone this repository on the OpenChamber host.
2. In **Settings → Extensions**, install from the local folder path and approve the `service` capability.

## Configuration

The service automatically looks for `agy` on `PATH` and in common install locations (`~/.local/bin/agy`, `/root/.local/bin/agy`, `/usr/local/bin/agy`, `/opt/homebrew/bin/agy`, `/usr/bin/agy`).

You can override the binary path with the `AGY_BIN` environment variable if needed.

## Testing

```bash
npm test
```

## License

MIT
