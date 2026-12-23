# Progress

**Address:** `/pages/progress.html` · **Who opens it:** students, only their own

## What it is for
It shows a child that they are getting better. It compares them with themselves, not with others.

## What you see
A weekly goal, best numbers, questions per week for 8 weeks, a 4-week calendar of practice days, one skill week by week, what got better, what to practise next, and the score sheet.

## How it works
1. The page loads your own results for the last weeks.
2. `js/progressGrowth.js` turns them into the numbers. It has no screen code, so it can be tested alone.
3. The weekly goal is about 10% above your usual week, with a minimum of 50 questions.
4. "Got better" compares your last 14 days with the 28 days before. A skill needs enough rounds and questions in both, otherwise it is left out.

## Why it works this way
- **A goal just above normal** is reachable. A fixed goal would bore strong students and defeat new ones.
- **Small samples are ignored** because two lucky rounds are not improvement.
- **The charts are drawn by our own code as SVG.** Chart libraries are large, and the project avoids extra packages (ADR-014).

## The code
| File | Its job |
|---|---|
| `js/progress.js` | The page |
| `js/progressGrowth.js` | Goals, trends, calendar |
| `js/dashboardData.js` | Loads results |
| `js/skillPanel.js` | Skill panels, if switched on |

## Good to know
- Switch: `progress` (default in the code: everyone).
- This page was rebuilt in December 2026. Teachers see a different, more detailed view on [Student details](../teacher/student-detail.md).

---
[All guides](../README.md)
