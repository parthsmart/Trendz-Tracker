# Live duel

**Address:** `/pages/live-duel.html` · **Who opens it:** students; staff can watch the list and switch it off

## What it is for
Two students race the same sums at the same moment for 60 seconds, each seeing the other's bar move. The page also holds the ghost race, battle royale and tournaments.

"Back to Duels" at the top returns to [Duels](duels.md), where play-later challenges are. The home page has one Live Duels card that opens this page.

## How it works
1. **Finding someone.** You press Find an opponent, or challenge a person in the online list. The search looks for the closest rating and slowly accepts a wider gap. After about 10 seconds with nobody, you race a **ghost**, a replay of an earlier run.
2. **Start.** Both browsers get a start time from the server and count down to the same moment.
3. **Race.** Each answer goes to the database, which marks it and tells both sides the new score.
4. **End.** More correct answers wins. If equal, whoever reached that score first wins.
5. **After.** The rating moves and a small XP bonus is given.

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
- **If the live connection drops,** the page asks for the state every little while, so a race can still finish.

## The code
| File | Its job |
|---|---|
| `js/liveDuel.js`, `js/liveDuelView.js` | The lobby and race |
| `js/royale.js`, `js/tournament.js` | The other games |
| `js/duelPresence.js`, `js/roundStatus.js` | Who is online, who is in a round |
| `shared/liveDuel.js`, `shared/royale.js`, `shared/tournament.js` | The rules |
| `api/_liveDuels.js`, `api/_royale.js`, `api/_tournaments.js` | Pairing and creating games |

## Data
| Name | What it does |
|---|---|
| `live_duel_answer` | Marks one answer |
| `live_duel_state` | The whole race as it stands |
| `live_duel_online_players` | Names for the online list |
| `royale_state`, `tournament_state` | The other games |

## Good to know
- Switches: `live_duels`, `ghost_race`, `battle_royale`, `tournaments`, `open_matchmaking` (default in the code: everyone).
- With open matchmaking on, any level and any centre can meet.
- The rules are written twice, in `shared/` and in SQL. Tests check that they agree, so change both.
- The "Online now" part has a new design that is built but may not be live yet.
- More: [Live duels and realtime](../basics/12-live-duels-and-realtime.md).

---
[All guides](../README.md)
