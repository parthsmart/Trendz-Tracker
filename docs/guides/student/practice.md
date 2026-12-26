# Practice (list of modes)

**Address:** `/pages/practice.html` · **Who opens it:** students, and all staff for their own practice

## What it is for
One simple page with a tile for each kind of practice: Basics, Flash Anzan, Elements, Memoriad, Calling Rounds, Simple, Rush, Abacus, National Competition and Jr.MCWC.

## How it works
1. The page takes the same menu list the whole site uses (`js/navConfig.js`).
2. It removes modes your teacher or level does not allow, and modes whose feature switch is off for you.
3. It draws a tile for each one left. The weak-spot drill gets a tile only when its switch is on.

## Why it works this way
Using the menu list again, not a second list, means the menu and this page can never disagree.

## The code
| File | Its job |
|---|---|
| `js/practiceHub.js` | Builds the tiles |
| `js/navConfig.js` | The one list of menu items |
| `js/studentAccess.js` | What this person may practise |

## Good to know
- Teachers and above see the modes too (switch `staff_practice`), but not Jr.MCWC. Their practice counts only on the Streak leaderboard and earns no XP.
- Hiding a tile is only for tidiness. The server checks access again when a round starts, so a saved link does not get around it.

---
[All guides](../README.md)
