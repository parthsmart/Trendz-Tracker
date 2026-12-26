# Flash Anzan

**Address:** `/pages/flash.html` · **Who opens it:** students and all staff

## What it is for
Numbers flash on the screen one after another. You add them in your head, usually by picturing an abacus, and type the total. It trains mental picture and focus.

## How it works
1. You choose digits (1 to 5), how many numbers, the speed and the mode (add, add and subtract, or simple).
2. The page calls the database function `flash_start`. The database makes the numbers and keeps the right total to itself.
3. The page plans the whole show before it begins: each number gets its time, with a tiny blank between numbers.
4. You type one answer. `flash_submit` marks it.

## Why it works this way
- **The blank between numbers** is needed. Without it, 7 followed by 7 would look like one long 7.
- **The timing corrects itself.** Browser timers run a little late, and across 50 numbers those delays would add up. The page compares with a precise clock each time and shortens the next wait. So the speed you chose is the speed you get.
- **Changing tab cancels the round.** Browsers slow down hidden tabs, so the show would no longer be fair.
- **One question per round** keeps it simple, and each try gives a clear yes or no.

## The code
| File | Its job |
|---|---|
| `js/flash.js` | Settings, the show, the answer |
| `js/flashTimeline.js` | Works out when each number appears |
| `js/flashStats.js` | Limits and history |
| `js/flashSimple.js` | The simple mode |

## Data
| Name | What it does |
|---|---|
| `flash_start`, `flash_submit` | Make a round, mark it |
| `drill_sessions`, `activity_results` (tables) | Open round, saved result |

## Good to know
- The switch `flash_anzan` in [Feature switches](../owner/feature-switches.md) hides this page. Links from a task, homework or a student's record still open it, so set work can be done.
- The numbers must be sent to the browser to be shown, so this mode cannot hide its questions the way Basics hides answers. The total itself stays in the database.
- Your last settings are remembered on that device only.
- A Flash personal best is about speed: the fastest setting you cleared with every answer right.

---
[All guides](../README.md)
