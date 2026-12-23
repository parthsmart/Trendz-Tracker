# Calling Rounds

**Address:** `/pages/oral-rounds.html` · **Who opens it:** students and all staff

## What it is for
The device reads numbers aloud and the student works out the answer by listening, as in a class where the teacher calls out sums.

## How it works
1. You choose the operation, the size of the numbers and the speed.
2. The page makes the sum in the browser.
3. It speaks using the voice already built into the phone or computer.
4. You type the answer and the page tells you at once if it is right.

## Why it works this way
- **The device's own voice** is free, works for any number and needs no sound files.
- **Nothing is saved.** The sum is made in the browser, so the score could not be trusted for a leaderboard. The score you see lives only in the open page. That is honest, and it takes the pressure away.

## The code
| File | Its job |
|---|---|
| `js/oralRoundsPage.js` | The page and the speaking |
| `js/oralRounds.js` | Makes the sums, checks allowed settings |

## Good to know
- Different devices have different voices. If there is no sound, check the silent switch and that the device has a voice installed.
- Because nothing is saved, Calling Rounds here do not add XP and do not keep a streak. The separate oral set on [Journey](journey.md) is marked and saved.
- "Oral rounds" is the older name. You will still see it in file names and switches (`oral_rounds`).

---
[All guides](../README.md)
