# DailySetup — "Daily Setup" planner

A personal daily planner made of four parts that share one set of data:

| Part | Where it lives | What it does |
|---|---|---|
| **Daily Setup** planner (desktop / web) | [`planner/index.html`](planner/index.html) (source: https://claude.ai/artifact/HGQdrwkGdgDDhJ3HRcgra1) | The full planner. Installed as a normal, resizable Claude desktop app named Daily Setup (one to three columns depending on window width). Keeps the timed pop-ups. |
| **iPhone widget** | [`iphone/Today-iPhone.js`](iphone/Today-iPhone.js) (source: https://claude.ai/artifact/EWiL5XwDqVv86d37Cxeyd1) | Scriptable script for home-screen and lock-screen widgets plus a tap-to-open checklist. |
| **Windows widget** | [`windows/`](windows/) (Electron) | Clear corner preview. Reads/writes the same `today-widget` repo. Its ⤢ button opens the Daily Setup app. |
| **Claude scheduled tasks** | Claude (cloud) | Write the morning brief, sweeps, evening summary and weekly review into the planner database. Daily Setup then forwards them to GitHub (the cloud tasks cannot reach the private repo themselves). |

## Sync between the planner and the widgets
The planner keeps its data in its own Claude database, and artifact pages can't reach GitHub. So when the planner is open in the **Claude desktop app**, it syncs through a small local helper, [`sync-helper/today-sync.js`](sync-helper/today-sync.js):

- Every minute, and a moment after any change, the planner calls the helper.
  - `get_remote` reads the widgets' ticks and notes. It's read-only.
  - `put_remote` writes the day plan, merged ticks and notes, and projects to the `today-widget` repo, but only when something changed.
- Ticks and notes are merged three ways: whatever changed on one side since the last sync wins, and notes edited on both sides are both kept.
- The helper reuses the Windows widget's settings (`%APPDATA%\Today Widget\config.json`), so the GitHub token stays in one place and never reaches the page.
- It's registered in the Claude desktop app's `claude_desktop_config.json` under `mcpServers.today-sync`. The Claude desktop app must be restarted after registering it.
- Uses no Claude usage. While the planner is closed, the widgets keep working on their own, and both sides catch up when the planner opens again.

The Windows widget ([`windows/`](windows/)) loads its screen from `app/index.html` in the `today-widget` repo, so screen fixes ship by updating that file. Then use tray → **Check for updates**.

## Data

### GitHub repo `today-widget` (private, branch `main`)
Used by the iPhone widget (and the Windows widget / scheduled tasks):

| Path | Contents |
|---|---|
| `data/days/YYYY-MM-DD.json` | The day plan written by Claude: `tasks[]`, `brief`, `evening` |
| `data/checks/YYYY-MM-DD.json` | Your edits for the day: `{ done: {taskId: true}, extra: [], notes: "", closedAt: null }` |
| `data/projects.json` | `{ projects: [...] }` |

### Planner artifact database
The planner artifact stores the same shapes in its own database (`claude.use('db')`):
`days/<date>`, `checks/<date>`, `weeks/<YYYY-Www>`, `weekchecks/<YYYY-Www>`, `config/projects`.

> The planner database and the GitHub repo are kept in step by Daily Setup through the local helper (see Sync above).

### Shapes
- **Task**: `{ id, text, done, important?, project?, detail?, source?, carriedDays? }`.
  `source` is one of `email`, `calendar`, `carry`, `chat`, `manual`, `note`, `meeting`, `capture`.
  Extra task ids start with `x` when added in the planner and `i` when added on the iPhone.
- **Brief** (`day.brief`): `summary`, `schedule[] { time "HH:MM", title, place?, link?, prep?, focus? }`, `deadlines[] { date, title, project?, source? }`, `emails[] { subject, from, action? }`
- **Evening** (`day.evening`): `summary`, `highlights[]`, `followups[]`
- **Week** (`weeks/<id>`): `goals[] { id, text, project? }`, `review { summary, perProject[] { project, status, next? }, stuck[] }`
- **Project**: `{ id, name, keywords[], archived, auto?, addedAt }` (`auto` = added by Claude)

## Daily rhythm (planner reminders)
| Time | Reminder |
|---|---|
| ~07:47–07:55 | Morning brief ready |
| 14:00 | Midday check: opens quick add |
| 20:05 | End-of-day summary ready |
| 22:00 | Night check-in: opens the full planner to tick tasks and close the day |

Unfinished tasks carry over to the next day ("Carried over · Nd").

## Features
- **Tasks**: tick, add, and remove extras. Typing `#tag` files a task under a project (e.g. `#vpc`, `#ppidk`, `#church`), matched by project id or name prefix. Important tasks get an accent dot.
- **Schedule** with next-event countdown and a Join button for `https://` meeting links.
- **Coming up**: deadlines for the next 14 days. Ones within 3 days are highlighted.
- **This week**: weekly goals and the weekly review.
- **Notes** in any language, saved automatically.
- **Close the day / Reopen**.
- **Projects**: add or archive. New ones are picked up by the next brief.

### Desktop app extras (planner)
- Permissions: `notifications`, `menu-bar`, `overlay`, `shortcuts`.
- Clear frameless widget (overlay), optionally pinned above other windows. Otherwise a vibrancy (Mac) or solid (Windows) window.
- Tray/menu-bar item showing tasks left, with Show widget / Quick add / Open full planner / Check in now.
- Global shortcut **Alt+Shift+T** opens quick add.
- Widget size 320×520 at the top right. Full planner size 460×820.

## iPhone setup
1. Install **Scriptable** from the App Store and create a script named `Today` with the contents of [`iphone/Today-iPhone.js`](iphone/Today-iPhone.js).
2. Create a **fine-grained GitHub token** that can read and write **Contents** on the `today-widget` repo only.
3. Run the script once. It asks for your GitHub username and the token, and keeps both in the iPhone Keychain.
4. Add a Scriptable widget (small, medium, large, or lock screen circular/rectangular) and choose the `Today` script. It refreshes about every 15 minutes.

Look: dark gradient `#26262e → #121216`, accent `#ff6b4d`.
