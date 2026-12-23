# Virtual abacus

**Address:** `/pages/abacus.html` · **Who opens it:** students and staff, when the switch is on

## What it is for
An abacus on the screen for a child who has left theirs at home, and for teachers to show a sum.

## How it works
1. The frame has 5 to 13 rods. Each rod has one bead worth 5 above the bar and four worth 1 below.
2. Tapping a bead moves it and the beads between it and the bar, as on a real one. The number is worked out from the positions.
3. There are four ways to use it: free play, make a given number, solve a sum, and a fading mode where the beads slowly disappear so that you must picture them.

## Why it works this way
- **It is a flat drawing, not the 3D model** from the home page. It must react at once on a cheap phone, and flat beads are easier to tap.
- **Nothing is saved.** It is a tool, not a test.

## The code
| File | Its job |
|---|---|
| `js/abacus.js` | The page and its four modes |
| `shared/abacus.js` | Bead rules: positions to number and back |

## Good to know
- Switch: `virtual_abacus` (default in the code: only the owner).
- Abacus skins from the [Store](store.md) change only the look.

---
[All guides](../README.md)
