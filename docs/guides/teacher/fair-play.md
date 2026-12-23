# Fair play checks

**Address:** `/pages/fair-play.html` · **Who opens it:** teachers, heads, directors and owners

## What it is for
A short list of results that were unusually fast. A person decides if they are fine.

## How it works
1. When a round is saved, the server compares its speed with a limit for that kind of practice.
2. Only what is physically impossible is refused. Anything that is merely surprising is **saved and put on this list**.
3. You see the student, the round and the reason. **Approve** keeps it. **Not counted** takes away its XP and its place on record boards. The row itself stays.
4. Each decision is recorded and can be reversed, and the XP comes back.
5. Owners and directors can change the limits here.

## Why it works this way
- **Good students are fast.** Refusing them automatically would punish the best. So the computer points, and a human decides.
- **The student sees only "under review",** never an accusation.

## The code
| File | Its job |
|---|---|
| `js/fairPlayReview.js` | The page |
| `shared/fairPlay.js` | The comparison |
| `api/_fairPlay.js` | Runs it when a round is saved |

## Data
| Name | What it does |
|---|---|
| `fair_play_queue`, `fair_play_decide`, `fair_play_history` | List, decision, record |
| `fair_play_thresholds` (table) | The limits |

## Good to know
- Before you decide, look at the student's other rounds. Steady improvement looks very different from one strange jump.
- Teachers see only their assigned students.
- More: [Fair play](../basics/15-fair-play.md).

---
[All guides](../README.md)
