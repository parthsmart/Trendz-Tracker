# National Competition practice

**Address:** `/pages/national.html` · **Who opens it:** students and all staff, when the switch is on

## What it is for
Practising the National Competition papers at their real length, on a page that looks like the printed competition paper.

## How it works
1. A student sees the papers of their own level. KA-2 and KA-3 use the Bud paper. Graduate, Master and Grandmaster use the Level 6 paper. Staff, and students without a level, choose any level.
2. There are three papers: plus and minus, multiplication, and reverse dodging or division. Each paper has sets 1 to 14.
3. Every paper takes 4 minutes. The clock starts when the paper opens, and the paper is marked when the time is over or when you press **Finish**.
4. All questions of a paper are on one long page. Scroll to the ones you like, or press a button at the top, such as **3D ÷ 1D**, to go to that kind. Enter goes to the next answer. The arrow keys move around the paper.
5. Nothing is marked while the clock runs. At the end the paper is marked in red: a tick for a right answer, and a cross with the right answer for a wrong one. The marks are at the top.

| Level | Paper 1 | Paper 2 | Paper 3 | Total |
|---|---|---|---|---|
| KA-1 | 200 | 200 | 200 | 600 |
| Bud (KA-2, KA-3) | 300 | 400 | 400 | 1100 |
| Level 1 | 300 | 400 | 400 | 1100 |
| Level 2 | 160 | 200 | 400 | 760 |
| Level 3 | 160 | 200 | 400 | 760 |
| Level 4 | 160 | 200 | 200 | 560 |
| Level 5 | 160 | 140 | 200 | 500 |
| Level 6 and above | 160 | 140 | 120 | 420 |

## Why it works this way
- **A blank is never wrong.** Marks are the number of right answers. Accuracy looks only at the questions you answered. Blanks are shown on their own line.
- **The counts come from the institute's "Ques Breakup to National Competition 2026".** The older practice sheets have slightly different counts. The owner chose the breakup.
- **Set 3 is the same for everybody.** The questions are made from the set number, so a class can do the same set and compare. They are not copies of the printed sheets.
- **Division asks for quotient and remainder.** For 35 ÷ 4 you type 8, and 3 in the R cell. An empty R means no remainder.
- **It looks like paper,** because the competition is on paper: black lines, orange number boxes, blue pen for answers. The owner asked for the printed look and one page, so no time is lost turning pages.
- **The columns follow the screen.** A computer shows 20 sums in a row, a phone 5, so nobody scrolls sideways.
- **It gives no XP,** because the browser does the marking, as in [Simple](simple.md).

## The code
| File | Its job |
|---|---|
| `js/nationalPractice.js` | Levels, papers, question making, marking |
| `js/nationalSheet.js` | Draws the paper |
| `js/nationalPracticePage.js` | The page, keyboard and clock |
| `js/nationalPracticeData.js` | Saving and history |
| `css/nationalSheet.css` | The printed look |

## Data
| Name | What it does |
|---|---|
| `simple_practice_results` (table) | Saved scores, with keys such as `nat_l4_2` (Level 4, Paper 2) |
| `national_practice_log` | Saves a score; checks the paper, the set and the numbers |

## Good to know
- Switch: `national_practice` (starts as only the owner). While it is on "Only me", students see "coming soon" and there is no tile on the Practice page. The owner opens the address directly.
- In a saved row, `total` is the number of answered questions, not the size of the paper.
- It counts as practice for the "has this student been active?" check, but not for the streak, the same as Simple.
- To change the counts of a paper, change `js/nationalPractice.js` and `national_paper_size` in the database together. A test compares them.

---
[All guides](../README.md)
