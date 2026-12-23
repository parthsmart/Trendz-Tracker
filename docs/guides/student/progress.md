# Progress

**Address:** `/pages/progress.html` · **Who opens it:** students, only their own

## What it is for
It shows a child that they are getting better. It compares them with themselves, not with others.

## What you see
- **This week's goal**, how far you are, and the days practised this week.
- **Your numbers:** streak, correct answers this week, best recent day and best recent week.
- **Questions per week** for 8 weeks, with the goal as a dashed line, and a 4-week calendar.
- **One skill at a time,** with one graph for correct answers, one for speed, a plain sentence and the next target.
- **What got better,** and what to practise next.
- **Skills: what is strong, what to practise,** if that switch is on: how many skills are strong, up to three to practise first with the reason, the times tables, then every skill beside its goal.
- **Attendance and this week in detail,** closed until you open it.
- **The Jr.MCWC score sheet.** Times are as large as scores, and the fastest time in each row is blue.

## How it works
1. The page loads your own results for the last weeks.
2. `js/progressGrowth.js` turns them into the numbers. It has no screen code, so it can be tested alone.
3. The weekly goal is about 10% above your usual week, with a minimum of 50 questions.
4. Weeks run Monday to Sunday, in India time.
5. "Got better" compares your last 14 days with the 28 days before. A skill needs enough rounds and questions in both, otherwise it is left out. Faster counts only if the answers did not get worse.
6. A skill is called **Strong** at 90% correct within its goal time. With fewer than 5 answers it says "Too few answers" instead of judging.

## Why it works this way
- **A goal just above normal** is reachable. A fixed goal would bore strong students and defeat new ones.
- **Small samples are ignored** because two lucky rounds are not improvement.
- **Correct answers come before speed.** The next target is about speed only once 90% is right.
- **Two small graphs, not one with two scales,** because a graph with two scales is hard for a child to read.
- **The charts are drawn by our own code as SVG.** Chart libraries are large, and the project avoids extra packages (ADR-014).

## The code
| File | Its job |
|---|---|
| `js/progress.js` | The page |
| `js/progressGrowth.js` | Goals, trends, calendar |
| `js/dashboardData.js` | Loads results |
| `js/skillPanel.js`, `js/skillsView.js` | The skills section, if switched on |
| `js/dashboardComponents.js` | The score sheet |

## Good to know
- Switches: `progress` for the page (default in the code: everyone); `skill_heatmap` and `exam_readiness` for the skills section (default in the code: only the owner).
- "Total time" in the score sheet leaves out rounds that were only partly done, because less work takes less time.
- This page was rebuilt in December 2026. Teachers see a different, more detailed view on [Student details](../teacher/student-detail.md).

---
[All guides](../README.md)
