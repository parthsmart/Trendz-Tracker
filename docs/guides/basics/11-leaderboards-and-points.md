# Leaderboards and points

## The formulas
| Board | How it is worked out |
|---|---|
| **Points** | For each weekly test section: right minus wrong, never below 0, times the multiplier. Plus points for each class attended |
| **Weekly tests** | Right minus wrong for each section, never below 0 |
| **XP** | XP earned in the period |
| **Streak** | Days in a row now |
| **Practice days** | Days with any practice |
| **Daily to-do** | Days with every task done |
| **Most improved** | This week's accuracy minus last week's, with enough practice in both weeks |

The multiplier, the attendance points and the minimum practice are set on [Competition settings](../owner/competition.md).

**Example.** A test with 40 right and 6 wrong gives 34. With a multiplier of 2 that is 68. Three classes at 10 points each add 30. Total: **98 points**.

## Points or XP?
**Points** come from tests and coming to class. **XP** comes from practice. They are separate, so a child who is weak in tests can still lead in practice.

## Who is on my board?
- Your own centre and your own level.
- If the owner allows it, all levels of your centre.
- Master and Grandmaster students of every centre appear everywhere.
- Never: switched-off students, and students that staff have hidden.

## Why only the top 10?
You see the ten best and yourself. Showing the whole list would tell everyone who is last.

## Why does a small child see "Top 25%"?
KA-1, KA-2 and KA-3 see friendly bands: Top 3, Top 10%, Top 25%, Top half and Growing. Staff always see exact ranks. The switch is `friendly_bands_young_levels`.

## "I finished a round but my rank did not move"
Boards are remembered for 60 seconds. After a round in the same tab they are read again. On another device it can take a minute. Also check which board and which week is open.

## Where in the code
Database function `leaderboard` (latest version in `supabase/migrations/70_staff_practice.sql`), `js/leaderboardData.js`, `shared/leaderboardBands.js`

---
[All guides](../README.md)
