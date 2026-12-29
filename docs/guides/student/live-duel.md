# Live duel

**Address:** `/pages/live-duel.html` · **Who opens it:** students; staff can watch the list and switch it off

## What it is for
Two students race the same sums at the same moment for 60 seconds, each seeing the other's bar move. The page also holds the ghost race, battle royale and tournaments.

"Back to Duels" at the top returns to [Duels](duels.md), where play-later challenges are.

## How it works
1. **Finding someone.** You press Find an opponent, or challenge a person in the online list. The search looks for the closest rating and slowly accepts a wider gap. After about 10 seconds with nobody, you race a **ghost**, a replay of an earlier run.
2. **Start.** Both browsers get a start time from the server and count down to the same moment.
3. **Race.** You type, and nobody has to press Enter: when the last digit is in, the answer is checked by itself.
   - Right: the next sum opens.
   - Wrong: the same sum stays, the box empties and you try again. There is no way past a wrong answer.
   - After a second wrong answer on the same sum, the box waits one second before it takes the next try.

   The page shows right or wrong at once, on any connection. In the background the database marks every try and tells both sides the real score.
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
- **The database marks each answer** so that a changed browser cannot win. The page works out the sum on the screen only to show right or wrong at once; its own marking never counts.
- **One second after a second wrong answer.** One slip can be put right at once. Without the wait, typing 1, 2, 3... would beat working out a small sum.
- **The next sum does not wait for the internet.** It used to, and every answer felt slow. The tries now go to the database in order, behind the screen.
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
| `live_duel_try` | Marks one try; a wrong one keeps the same question |
| `live_duel_answer` | The older way, still used by the Android app: a wrong answer moves on |
| `live_duel_state` | The whole race as it stands |
| `live_duel_online_players` | Names for the online list |
| `royale_state`, `tournament_state` | The other games |

## Good to know
- Switches: `live_duels`, `ghost_race`, `battle_royale`, `tournaments`, `open_matchmaking` (default in the code: everyone).
- Quick match, challenges, rematches, ghost races and tournament matches all check answers by themselves. Battle royale still uses Enter.
- Wrong tries are not free: they lower the accuracy that XP is counted from. The result says "8 correct in 10 tries".
- If the connection drops, you can keep solving. The page says so and sends the waiting answers again every second. Answers that have not arrived 2 seconds after the end do not count.
- With open matchmaking on, any level and any centre can meet.
- The rules are written twice, in `shared/` and in SQL. Tests check that they agree, so change both.
- The "Online now" part has a new design that is built but may not be live yet.
- More: [Live duels and realtime](../basics/12-live-duels-and-realtime.md).

---
[All guides](../README.md)
