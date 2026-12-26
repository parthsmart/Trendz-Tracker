# Leaderboard

**Address:** `/pages/leaderboard.html` · **Who opens it:** students, owners and directors

## What it is for
Friendly competition. There are several boards so that different children can shine: the fastest, the steadiest and the most improved.

## The boards
| Board | What it ranks |
|---|---|
| Points | Weekly test points and attendance |
| Weekly tests | Points in the tests |
| XP | Practice XP |
| Streak | Days in a row |
| Practice days | Days with practice |
| Daily to-do | Days with every task done, or speed on one task |
| Most improved | This week's accuracy minus last week's |

## How it works
1. The page asks the database function `leaderboard` for a board, a period and a level.
2. The database works out the ranks and returns the top 10 and your own row.
3. The page draws the podium and the table. It never works out a rank itself.
4. The answer is remembered for 60 seconds, and forgotten as soon as you finish a round.

## Why it works this way
- **Only the top 10 and you.** Nobody is shown as last, and names of weaker students are not passed around.
- **Children in KA levels see bands** such as "Top 25%" and not "#214". A big number tells a small child nothing except "you are bad".
- **First name and initial only.** Full names are not sent.
- **Boards cover one centre,** except that Master and Grandmaster students of every centre appear on all of them, because each centre has too few to compete alone.

## The code
| File | Its job |
|---|---|
| `js/leaderboard.js`, `js/leaderboardView.js`, `js/leaderboardPodium.js` | The page |
| `js/leaderboardData.js` | Loads boards, writes "How it works" |
| `shared/leaderboardBands.js` | Friendly bands |

## Data
| Name | What it does |
|---|---|
| `leaderboard`, `weekly_test_leaderboard`, `todo_task_leaderboard` | The boards |
| `competition_rules` | The current rule numbers |
| `leaderboard_group_size` | Size of the group, used for bands |

## Good to know
- The switch `leaderboard` in [Feature switches](../owner/feature-switches.md) closes this page for students and staff.
- Staff can hide one student from all boards. They still appear in live duels.
- Teachers and heads appear only on the Streak board, with a label.
- The formulas are in [Leaderboards and points](../basics/11-leaderboards-and-points.md).

---
[All guides](../README.md)
