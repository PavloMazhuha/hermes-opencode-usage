# OpenCode Usage — Hermes plugin

Shows the [OpenCode Go](https://opencode.ai/) plan's usage windows inside the **Hermes desktop app**:

- a **status-bar chip** (`OpenCode 5h 4%`) with a coloured dot that turns yellow / orange / red at 50% / 70% / 90% used, and a tooltip listing all three windows with reset times;
- an **OpenCode Usage page** (`/opencode-usage`, sidebar row + ⌘K command “OpenCode: open usage dashboard”) with three cards — *Rolling 5 hours*, *Weekly*, *Monthly* — each showing the percent used, a progress bar, “resets in … · date”, a **Refresh** button and a link to opencode.ai.

The numbers are the plan usage windows reported by opencode.ai for the account behind your OpenCode Go API key (rolling 5-hour, weekly and monthly percentages plus reset timestamps). There are no dollar amounts: the plan's endpoint reports percentages only.

## Requirements

- Hermes with the desktop app (the backend route needs the Hermes web server/gateway).
- An **OpenCode Go** API key stored as `OPENCODE_GO_API_KEY` in the active profile's `.env` (this is the same key Hermes already uses when `model.provider: opencode-go`). The plugin declares the variable in `plugin.yaml` (`requires_env`), so Hermes prompts for it during a catalog install.

## Install

From this repository (Git URL):

```bash
hermes plugins install PavloMazhuha/hermes-opencode-usage --enable
```

Then use the desktop app:

- **Local backend** (agent and desktop app on the same machine): the app copies the package's `desktop/plugin.js` into its own `desktop-plugins/opencode-usage/` on the next configure/restart pass. The desktop half is opt-in — toggle **OpenCode Usage** on under **Capabilities → Plugins** (or Settings → Plugins).
- **Remote backend** (agent on a server, desktop app on your computer): the desktop half must live on the machine running the app. In the desktop app's Plugins page use **Install from Git** with the Desktop target checked (or clone this repo's `desktop/plugin.js` into `<hermes home>/desktop-plugins/opencode-usage/plugin.js` on that machine), then enable it in Plugins.
- If the desktop app is focused on another Hermes profile when you open the page, add `opencode-usage` to that profile's `plugins.enabled` list in its `config.yaml` too — the backend consent gate is per profile.

From the Hermes plugin catalog (if listed): `hermes plugins install opencode-usage --enable`.

## How it works

- **Agent half** — a dashboard plugin (`dashboard/manifest.json` + `dashboard/plugin_api.py`, registered as a no-op `register()` in `__init__.py`). It serves `GET /api/plugins/opencode-usage/usage`, which asks `https://opencode.ai/zen/go/v1/usage` with `Authorization: Bearer $OPENCODE_GO_API_KEY`, normalises the `rolling` / `weekly` / `monthly` windows (`percent`, `resetsAt`) and returns them with a `fetchedAt` timestamp. A 30-second in-memory memo keeps polling cheap; `?refresh=true` bypasses it. It registers no tools, hooks or middleware.
- **Desktop half** — `desktop/plugin.js`: plain ESM using only `@hermes/plugin-sdk` (status-bar chip, route page, sidebar nav row, palette command; theme CSS variables; no hardcoded colours). It polls its own backend namespace through `ctx.rest('/usage')` every 60 s while mounted and keeps the last good numbers if a refresh fails.

## Privacy and disclosure

- Network: the backend makes one HTTPS GET to `https://opencode.ai/zen/go/v1/usage` (the same endpoint the OpenCode web console uses) with your `OPENCODE_GO_API_KEY` when the page/chip polls and the memo is older than 30 s, or when you press Refresh. No other hosts are contacted.
- Credentials: the key is read server-side through Hermes's secret scope (`agent.secret_scope.get_secret`) and stays in the Hermes process. The desktop app only receives percentages and reset timestamps.
- Storage: nothing is written to disk; the memo lives in process memory. No telemetry, no analytics, no auto-updating code.

## Development

```bash
hermes plugins validate . --install-deps   # same checks the catalog CI runs
hermes plugins doctor .                    # runtime contracts + desktop-copy freshness
```

To iterate on the desktop half against a local checkout, link the package into `~/.hermes/plugins/opencode-usage` and save `desktop/plugin.js` — the desktop app re-syncs a linked package's copy on every save.

## License

MIT — see [LICENSE](LICENSE).
