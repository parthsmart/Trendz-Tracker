# Memoriad (choose an event)

**Address:** `/pages/memoriad.html` · **Who opens it:** students and all staff

## What it is for
Memoriad is a world competition in mental calculation. This page lists its events (Calendar dates, Additions, Multiplications, Division and Square roots) with your past scores.

## How it works
1. The page shows the events you are allowed to use.
2. Your history is read from `activity_results`.
3. You pick an event and its settings, and go to the [competition stage](memoriad-play.md).

## Why it works this way
Choosing and playing are separate pages so the stage can be empty and quiet, like a real competition screen.

## The code
| File | Its job |
|---|---|
| `js/memoriad.js`, `js/memoriadCard.js` | List and history |
| `js/memoriadConfig.js` | Event rules: how many questions, how long |
| `js/memoriadStats.js` | Best scores and summaries |

## Good to know
- Switch: `memoriad` (default in the code: everyone).
- Memoriad rounds earn double XP because one round takes much longer than a drill.

---
[All guides](../README.md)
