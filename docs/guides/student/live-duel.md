# Live duel

**Address:** `/pages/live-duel.html` · **Who opens it:** students; staff can watch the list and switch it off

## What it is for
Two students race the same sums at the same moment for 60 seconds, each seeing the other's bar move. The page also holds the ghost race, battle royale and tournaments.

## How it works
1. **Finding someone.** You press Find an opponent, or challenge a person in the Online now list. The search looks for the closest rating and slowly accepts a wider gap. After about 10 seconds with nobody, you race a **ghost**, a replay of an earlier run.
2. **Start.** Both browsers get a start time from the server and count down to the same moment.
3. **Race.** Each answer goes to the database, which marks it and tells both sides the new score.
4. **End.** More correct answers wins. If equal, whoever reached that score first wins.
5. **After.** The rating moves and a small XP bonus is given.

**The Online now list**
- It holds everybody who is online on the website or in the Android app, 100 names at a time. **Show more** brings the next names, and the search box finds one student by name.
- Moving from one page to another does not take you off the list. Leaving the site does, usually within 3 to 6 seconds.
- If a phone's battery dies or the signal is lost, nobody says goodbye, so the name can stay up to about a minute and a half.
- A student in the middle of a practice round shows "In a round" and cannot be challenged then.

**Other games here**
| Game | In short |
|---|---|
| Ghost race | Against your own best or this week's top run. Not rated |
| Battle royale | Up to 20 players, 30-second rounds, the lowest quarter goes out each round |
| Tournament | A knockout for 8, 16 or 32 players, started by staff |

## Why it works this way
- **A rating** (the same idea as in chess) pairs equals better than class levels do. Beating a strong player gives more; a narrow loss costs little. Harder questions come with a higher rating.
- **The database marks each answer** so that a changed browser cannot win.
- **Ready-made reactions only.** Children who do not know each other should not be able to send free text.
- **The database keeps the online list, not the pages.** If every page told every other page about each move, 1,000 students would make a million messages. Now each page tells only the database, and only pages showing the list get the news, gathered into one message every few seconds.
- **If the live connection drops,** the page asks for the state every little while, so a race can still finish.

## The code
| File | Its job |
|---|---|
| `js/liveDuel.js`, `js/liveDuelView.js` | The lobby and race |
| `js/royale.js`, `js/tournament.js` | The other games |
| `js/duelOnline.js`, `js/duelPresence.js` | Who is online, invitations |
| `js/roundStatus.js` | Who is in a round |
| `shared/liveDuel.js`, `shared/royale.js`, `shared/tournament.js` | The rules |
| `api/_liveDuels.js`, `api/_royale.js`, `api/_tournaments.js` | Pairing and creating games |

## Data
| Name | What it does |
|---|---|
| `live_duel_answer` | Marks one answer |
| `live_duel_state` | The whole race as it stands |
| `duel_here` | A page says: here, in a round, away or left |
| `duel_online` | The online list, page by page, with search |
| `royale_state`, `tournament_state` | The other games |

## Good to know
- Switches: `live_duels`, `ghost_race`, `battle_royale`, `tournaments`, `open_matchmaking` (default in the code: everyone).
- `old_app_lobby` (default in the code: everyone) keeps students with the old Android app (1.1 or older) in the list. Turn it off once students have the new app: only then can the list hold thousands.
- With open matchmaking on, any level and any centre can meet.
- The rules are written twice, in `shared/` and in SQL. Tests check that they agree, so change both.
- More: [Live duels and realtime](../basics/12-live-duels-and-realtime.md).

---
[All guides](../README.md)
