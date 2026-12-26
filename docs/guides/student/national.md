# National Competition practice

**Address:** `/pages/national.html` · **Who opens it:** students and all staff, when the switch is on

## What it is for
Practising the National Competition papers at their real length, in a sheet that looks and works like Excel.

## How it works
1. A student sees the papers of their own level. KA-2 and KA-3 use the Bud paper. Graduate, Master and Grandmaster use the Level 6 paper. Staff, and students without a level, choose any level.
2. There are three papers: plus and minus, multiplication, and reverse dodging or division. Each paper has sets 1 to 14.
3. You may set a time limit (5 to 30 minutes) or work with a stopwatch.
4. The sheet opens over the whole screen, 40 questions on a page, with the pages as tabs at the bottom. Enter goes to the next answer. The arrow keys move from cell to cell.
5. Nothing is marked while you work. After **Finish**, right answers turn green and wrong ones red with the right answer under them. The first tab shows the result.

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
- **An unfinished sheet waits for you.** It is kept on the same device, so closing the page does not lose 200 answers.
- **It gives no XP,** because the browser does the marking, as in [Simple](simple.md).

## The code
| File | Its job |
|---|---|
| `js/nationalPractice.js` | Levels, papers, question making, marking |
| `js/nationalSheet.js` | Draws the sheet |
| `js/nationalPracticePage.js` | The page, keyboard and clock |
| `js/nationalPracticeData.js` | Saving, history, the unfinished sheet |
| `css/nationalSheet.css` | The Excel look |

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
