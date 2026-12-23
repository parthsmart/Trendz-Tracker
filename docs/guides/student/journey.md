# Journey and mascot

**Address:** `/pages/journey.html` · **Who opens it:** students; teachers and owners see a review view

## What it is for
It turns a class level into a map. Each level is an island with stages. Clearing enough stages opens a boss round, a short exam for that level.

## How it works
1. You choose a mascot: owl, robot or dragon. Its look grows with your level.
2. Each island has 6 stages, and each stage counts **real practice** done since you first opened the island.
3. Any 5 of the 6 stages open the boss round.
4. The server makes the boss paper, keeps the answers and marks it. 80% passes, with up to 3 tries a day.
5. Passing marks you "ready for level-up", and a teacher sees it.
6. **The game never changes your level.** A person does.

Seasons are 8-week themes with their own board. When no theme is running, a season is simply the calendar month.

## Why it works this way
- **5 of 6 stages** means one mode a child dislikes, or has no computer for, does not block them.
- **A teacher decides the level** because the level drives lessons, tests and fees. A game should advise, not decide.
- **Stages read practice that is already saved,** so there is no second score to cheat on.

## The code
| File | Its job |
|---|---|
| `js/journey.js`, `js/mascot.js` | Map and mascot |
| `shared/world.js` | Islands, stage rules, boss papers, seasons |
| `api/_journey.js` | Boss round and oral set |

## Data
| Name | What it does |
|---|---|
| `my_world` | Your whole map in one answer |
| `journey_sessions` | Boss papers |
| `journey_staff_board`, `journey_levelup_review` | The teacher's list and decision |
| `season_save`, `season_cancel` | Owners plan seasons |

## Good to know
- Switches: `journey_map` and `seasons` (default in the code: everyone).
- The stage list is in `shared/world.js` and in the table `journey_stages`. A test checks that both match.

---
[All guides](../README.md)
