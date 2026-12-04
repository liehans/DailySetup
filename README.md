# DailySetup — "Daily Setup" planner

A personal daily planner. Every device reads and writes one store, a private Google Sheet (the **hub**). A change on one device shows on the others within a minute, and nothing depends on the PC or the Claude desktop app being open.

| Part | Where it lives | What it does |
|---|---|---|
| **Hub** | Google Sheet + [`hub/Code.gs`](hub/Code.gs) (Apps Script web app) | Stores every document as one row: `path, json, updatedMs, rev, by`. Saves use the `rev` number, so two devices never overwrite each other silently. Every call needs the key from the Sheet's `setup` tab. |
| **Daily Setup web app** (phone, tablet, any browser) | [`docs/`](docs/) on GitHub Pages: https://liehans.github.io/DailySetup/ | The full planner and its settings. Can be installed to the home screen (Share → Add to Home Screen). Switches between full and widget view. |
| **Windows widget** | [`windows/`](windows/) (Electron) | Clear corner widget. At check-in times it pops forward so you can tick, move or cancel tasks right there. Its ⤢ button and tray → **Open Daily Setup** open the web app in its own window. |
| **iPhone widget** | [`iphone/Today-iPhone.js`](iphone/Today-iPhone.js) (Scriptable) | Home-screen and lock-screen widgets, plus a tap-to-open list: tick, move, cancel, add, note, close the day. |
| **Claude scheduled tasks** | Claude (cloud) | Morning brief, midday and evening sweeps, night check-in and weekly review, from email, calendar and Claude chats. They copy the Sheet into the planner database at the start of each run and write their changes back to the Sheet at the end. |

The key is never stored in this repo. It lives in the Sheet, `%APPDATA%\Today Widget\config.json`, the iPhone Keychain, and each browser's local storage.

## Set up the hub (once)
1. Open the Daily Setup Google Sheet → **Extensions → Apps Script**. Replace the code with [`hub/Code.gs`](hub/Code.gs) and save.
2. Choose `setup` in the function list and press **Run** (allow access). This creates the key and writes it to the `setup` tab.
3. **Deploy → New deployment → Web app**. Execute as **Me**, access **Anyone**. Copy the Web app URL (ends in `/exec`) into `setup!B3`.
4. Enter the URL and key once on each device:
   - **Windows widget**: tray → Settings…
   - **Web app**: the Connect banner (or open it from the widget's ⤢, which passes them along)
   - **iPhone**: run the script once

## Data (hub documents)
| Path | Contents |
|---|---|
| `days/YYYY-MM-DD` | The day plan written by Claude: `tasks[]`, `brief`, `evening` |
| `checks/YYYY-MM-DD` | Your edits for the day: `{ done:{id:true}, moved:{id:"YYYY-MM-DD"}, dropped:{id:true}, extra:[], notes:"", closedAt }` |
| `weeks/<YYYY-Www>`, `weekchecks/<YYYY-Www>` | Weekly goals and review, and your ticks on them |
| `config/projects` | `{ projects: [...] }` |
| `config/settings` | `{ popups: { morning, midday, evening, night } }` (times as `HH:MM`, or `""` for off) |

Moving a task marks it `moved` on its day and adds a copy (`id: "m-<id>"`, `source: "carry"`) to the target day. Cancelling marks it `dropped`. Moved and cancelled tasks don't count as open. Undo reverses either one.

### Shapes
- **Task**: `{ id, text, done, important?, project?, detail?, source?, carriedDays?, from? }`.
  `source` is one of `email`, `calendar`, `carry`, `chat`, `manual`, `note`, `meeting`, `capture`.
  Extra task ids start with `x` when added in the planner and `i` when added on the iPhone.
- **Brief** (`day.brief`): `summary`, `schedule[] { time "HH:MM", title, place?, link?, prep?, focus? }`, `deadlines[] { date, title, project?, source? }`, `emails[] { subject, from, action? }`
- **Evening** (`day.evening`): `summary`, `highlights[]`, `followups[]`
- **Week** (`weeks/<id>`): `goals[] { id, text, project? }`, `review { summary, perProject[] { project, status, next? }, stuck[] }`
- **Project**: `{ id, name, keywords[], archived, auto?, addedAt }` (`auto` = added by Claude)

## Daily rhythm
Pop-up times are set in Settings (web app) and apply to every device. The defaults are:

| Time | Check-in |
|---|---|
| 07:55 | Morning brief |
| 14:05 | Midday catch-up |
| 20:05 | Evening summary |
| 22:00 | Night check-in: finish, move, or cancel what's left, then close the day |

Outside these times the widgets stay quiet. Unfinished tasks carry over to the next day ("Carried over · Nd").

## Features
- **Tasks**: tick, add, and remove extras. Typing `#tag` files a task under a project (e.g. `#vpc`, `#ppidk`, `#church`), matched by project id or name prefix. Important tasks get an accent dot.
- **Schedule** with next-event countdown and a Join button for `https://` meeting links.
- **Coming up**: deadlines for the next 14 days. Ones within 3 days are highlighted.
- **This week**: weekly goals and the weekly review.
- **Notes** in any language, saved automatically.
- **Close the day / Reopen**.
- **Projects**: add or archive. New ones are picked up by the next brief.

## iPhone setup
1. Install **Scriptable** from the App Store and create a script named `Daily Setup` with the contents of [`iphone/Today-iPhone.js`](iphone/Today-iPhone.js).
2. Run it once and paste the Web app URL and key. Both are kept in the iPhone Keychain.
3. Add a Scriptable widget (small, medium, large, or lock screen) and choose the script. It refreshes about every 15 minutes.
4. Add the web app to the home screen from Safari for the full planner and its settings. For check-in pop-ups on the iPhone, use Shortcuts → Automation → Time of Day → Run Script.

Look: dark gradient `#26262e → #121216`, accent `#ff6b4d`.
