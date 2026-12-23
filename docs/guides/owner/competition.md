# Competition settings

**Address:** `/pages/competition.html` · **Who opens it:** owners and directors

## What it is for
The few numbers that shape the leaderboards.

## The settings
| Setting | What it changes |
|---|---|
| Weekly test multiplier | How much a test point is worth on the Points board |
| Points for attending | Points for each session marked present |
| Entries needed for Most improved | How much practice both weeks need |
| Names on boards | First name and initial, or the ID |
| All-levels board | Whether students can see all levels of their centre together |

## How it works
Each setting is one row in the table `competition_settings`. The leaderboard function reads them every time it runs, so a change works at once. The "How it works" text on the leaderboard uses the same numbers.

## Why it works this way
Numbers that people like to adjust belong in settings, not in code. Nobody should need a release to change 10 points to 15.

## The code
| File | Its job |
|---|---|
| `js/competition.js` | The page |
| `js/leaderboardData.js` | Uses the rules in the explanation |

## Data
| Name | What it does |
|---|---|
| `competition_settings` (table) | The values |
| `competition_rules` | Lets students read them, but not change them |

## Good to know
- A change also affects weeks that are already over, because points are worked out fresh. Change it at the start of a month.
- XP is not controlled here. Its formula is in the database.

---
[All guides](../README.md)
