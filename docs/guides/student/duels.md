# Duels (play later)

**Address:** `/pages/duels.html` · **Who opens it:** students; staff can look

## What it is for
Challenge a classmate even if they are not online. You play now, they play later, and the site compares.

## What you see
"Play now" has the live games: live duel, ghost race, battle royale and tournaments. It is hidden when all four are switched off. Below it you challenge someone, see whose turn it is and read your results.

## How it works
1. Choose a person, a practice and a length: 1, 2 or 3 minutes.
2. If they are online, they can be invited to a [live duel](live-duel.md). If not, a play-later duel is created.
3. The server saves a **seed**, a number from which the questions are made. Both players' questions come from the same seed, so they are identical.
4. More correct answers wins. If equal, the shorter time wins.
5. The duel shows in the other player's notifications until they play or it runs out.

## Why it works this way
- **A seed** is a neat way to be fair: nothing has to be copied, and nobody can say their paper was harder.
- **A limit of three challenges a day** keeps duels special and stops one child flooding another.
- **Same centre and level,** so the match is fair and the children know each other.

## The code
| File | Its job |
|---|---|
| `js/duels.js`, `js/duelsView.js` | The page |
| `js/duelPresence.js` | The "online" dots |
| `api/_duels.js` | Create, cancel, start |

## Data
| Name | What it does |
|---|---|
| `duel_options` | People you may challenge |
| `my_duels` | Your turn, waiting, finished |

## Good to know
- Switch: `duels` (default in the code: everyone).
- A student who blocked you simply does not appear. The page does not say why, on purpose.

---
[All guides](../README.md)
