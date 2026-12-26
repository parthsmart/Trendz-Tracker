# Jr.MCWC

**Address:** `/pages/round-scores.html` · **Who opens it:** students and owners/directors

## What it is for
Jr.MCWC is the Junior Mental Calculation World Championship, the main exam the students train for. This page does three things: sit a paper online, write down the scores of a paper done elsewhere, and look at the full score sheet.

## How it works
**Online paper**
1. You choose a group and either a full paper or one category. The server (`/api/jmcwc`) builds the paper. The answers stay in a table that no student can read.
2. While you work, answers are saved as you go and the page tells the server regularly that you are still there.
3. If you leave the tab, the clock pauses. A full paper allows two hours of **active** time.
4. When you submit, the server marks every answer. Some questions can give half marks.

**Writing down a paper score**
1. You start a round. The database gives it the next number in your own series.
2. You type correct, total and time for each category.
3. You can change it for 7 days, unless a teacher has verified it.

**Score sheet**
Rounds side by side, like the paper sheet the institute has always used. It can be printed or saved.

## Why it works this way
- **Answers are saved as you go** because losing an hour's paper to a power cut would be awful. Unsent answers are also kept on the device and sent when you return.
- **Active time** is used so that a child called to dinner is not punished.
- **Round numbers come from the database,** so two devices can never create the same round twice.

## The code
| File | Its job |
|---|---|
| `js/roundScores.js` | The page |
| `js/jmcwcClient.js`, `js/jmcwcPaper.js` | The online paper |
| `js/roundScoresheet.js` | The score sheet, print and picture |
| `api/_jmcwcGenerate.js`, `api/_jmcwcGrade.js` | Make and mark papers |
| `shared/jmcwcSaveQueue.js` | Keeps unsent answers safe |

## Data
| Name | What it does |
|---|---|
| `student_rounds`, `results` | Rounds and scores typed by hand |
| `jmcwc_attempts`, `jmcwc_scores` | Online papers and their marks |
| `jmcwc_payloads` | Secret answer keys, server only |
| `start_round` | Opens a round with the right number |

## Good to know
- The switch `jr_mcwc` in [Feature switches](../owner/feature-switches.md) hides this page. A link to one score or round still opens it, but a daily Jr.MCWC task does not.
- "Main round" is the old name. Older code and tables still say `main_round` or `jmcwc`.
- "Old simulator" and "New simulator" are series. Only the current series accepts new rounds.
- Online papers earn double XP because of their length.

---
[All guides](../README.md)
