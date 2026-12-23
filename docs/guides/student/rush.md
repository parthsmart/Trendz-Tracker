# Rush

**Address:** `/pages/rush.html` · **Who opens it:** students and staff, when the switch is on

## What it is for
A fast game: as many quick sums as possible in 1, 2 or 3 minutes, or until the third mistake. Skipping is free: it only costs time.

## How it works
1. `/api/drill` starts a run and gives a long list of sums.
2. The page moves on the moment you type the right answer. To do that it must know the answers, so in this mode they are sent.
3. At the end the page sends what you typed. The server marks it all again and measures the time itself.
4. The board shows the best run this week for the same type, mix and length.

## Why it works this way
Waiting for the server after every sum would ruin the feel of a sprint. So the browser marks for speed, and the server marks for truth. Only the server's number is saved.

## The code
| File | Its job |
|---|---|
| `js/rush.js` | The game |
| `shared/rush.js` | Rules used by page and server alike |
| `api/_rush.js` | Start, mark again, save |

## Data
| Name | What it does |
|---|---|
| `my_rush_bests` | Your best runs |
| `rush_leaderboard` | Best runs this week or month |

## Good to know
- Switch: `rush_mode` (default in the code: only the owner). If other students see "Coming soon", that is why.
- Unusual runs go to the fair-play list.

---
[All guides](../README.md)
