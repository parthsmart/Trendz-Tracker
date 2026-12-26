# Simple

**Address:** `/pages/simple.html` · **Who opens it:** students and all staff

## What it is for
Gentle practice for beginners: small sums that need no abacus formula, multiplication tables and division from the tables.

## How it works
1. You choose an activity, for example 1 digit 4 rows, a times table, or a mix.
2. You choose a time: 30 seconds, 1, 2 or 5 minutes. The browser makes the questions and marks them when the round ends.
3. The score is saved with the database function `simple_practice_log`.
4. You can also write down practice done away from the screen, up to 7 days back.

## Why it works this way
- **No-formula sums** never need the abacus "friend" formulas, so a new child can succeed from day one.
- **Division uses the times tables backwards,** so every answer is a whole number.
- **Every online round has a timer,** the same choices as [Basics](basics-practice.md). The owner removed the stopwatch from both on 2026-12-26. Old scores are kept.
- **It gives no XP,** because the browser does the marking. A score that a child could edit should not lift them on a board.

## The code
| File | Its job |
|---|---|
| `js/simplePracticePage.js` | The page |
| `js/simplePractice.js` | Activities and question making |
| `js/simplePracticeData.js` | Saving and history |

## Data
| Name | What it does |
|---|---|
| `simple_practice_results` (table) | Saved scores |
| `simple_practice_log`, `simple_practice_delete` | Add or remove your own entry |

## Good to know
- The switch `simple_practice` in [Feature switches](../owner/feature-switches.md) hides this page. Saved scores are kept.
- The table also holds [National Competition](national.md) scores under their own keys. This page shows only its own.
- Simple practice does count as practice for the "has this student been active?" check, though not for XP.
- To add an activity, change both `js/simplePractice.js` and the allowed list in the database function, which needs a migration.

---
[All guides](../README.md)
