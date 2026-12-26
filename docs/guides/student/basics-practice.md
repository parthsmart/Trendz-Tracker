# Practise Basics online

**Address:** `/pages/basics-practice.html` · **Who opens it:** students and all staff

## What it is for
The main speed trainer. Choose a category and a time (30 seconds, 1, 2 or 5 minutes) and answer as many sums as you can.

## How it works
1. **Start.** The page asks `/api/drill` for a round. The server checks who you are and what you may practise, makes the questions, saves the correct answers in the database and sends back **only the questions**.
2. **Play.** One sum is shown at a time. The page keeps the clock and collects what you type.
3. **Finish.** The page sends your answers. The server marks them against its saved copy, checks its own clock, saves the score and returns the marks.
4. **After.** The result card shows the score, XP and any personal best. XP is added by the database by itself when the score is saved.

The same page also runs the daily challenge, play-later duels, homework, to-do tasks and weekly-test sections. The link tells it which one, and the server checks that you may do it.

## Why it works this way
- **Answers stay on the server** because anything sent to a browser can be read by a curious student. See [Why the server marks answers](../basics/06-why-the-server-marks-answers.md).
- **The question on screen when time runs out is not counted.** You had no fair chance to answer it. A question you skip does count as wrong, otherwise people would skip every hard one.
- **Every round has a timer.** There is no stopwatch or "no limit" choice, so scores are easy to compare. The owner removed it on 2026-12-26.
- **The same sum never comes twice in a row,** so nobody gets a free answer.

## The code
| File | Its job |
|---|---|
| `js/basicsPractice.js` | Runs the round |
| `js/answerSlots.js`, `js/questionLayout.js` | Answer boxes and how a sum is laid out |
| `api/drill.js` | Start and submit |
| `api/_drills.js` | Makes questions and marks answers |
| `api/_fairPlay.js` | Checks for impossible speed |
| `js/xpRewards.js` | Result card |

## Data
| Name | What it does |
|---|---|
| `drill_sessions` (table) | The open round with its secret answers. Students cannot read it |
| `results` (table) | The saved score, marked as coming from the site |
| `xp_round_summary_for` | XP and best for this round |

## Good to know
- Old scores from the removed stopwatch rounds are kept. They still show in history with an "Unlimited" label.
- Refreshing in the middle of a round loses that round. The server keeps the open session, but nothing is scored until it is submitted.
- A very fast result is still saved but may say "under review" until a teacher looks. See [Fair play](../basics/15-fair-play.md).
- New question types need two changes: a generator in `api/_drills.js` and a row in [Categories](../owner/categories.md).

---
[All guides](../README.md)
