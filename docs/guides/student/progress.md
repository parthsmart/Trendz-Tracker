# Progress

**Address:** `/pages/progress.html` · **Who opens it:** students, only their own

## What it is for
It shows a child how much they practise one thing, and how their score is growing. It compares them with themselves, not with others.

## What you see
- **Two dropdowns.** The first picks the category (Basics, Elements, Simple practice, Flash Anzan, Memoriad, Rush, Jr.MCWC). The second picks the type inside it, such as 1D4R. Everything below is for that type only. Only categories and types the child has practised are listed.
- **This week:** how many questions the child did in that type, the rounds this week and this month, and last week's questions. There is a button to practise that type.
- **Your numbers:** rounds today, then three best scores written like 38/40 (correct out of attempted):
  - **Best day** is the best score on any day.
  - **Best this month** is the best score since the 1st.
  - **Best score** is the best one with nothing wrong, such as 36/36.
- **Practice calendar.** One square is one day, for the last 26 weeks (15 on a phone). Darker green means more rounds. Tap a square to see that day.
- **Your scores.** One bar for each day, week or month with practice. Light blue is the most questions attempted, dark blue in front of it is the most correct.
- **Jr.MCWC** is in the first dropdown if the child has competition rounds. Picking it shows the score sheet table instead of the numbers, calendar and graph. Times are as large as scores, and the fastest time in each row is blue.
- **Attendance,** closed until you open it.
- **Learning resources.**

## How it works
1. One round is one minute of practice. 30 seconds is half a round and 2 minutes is 2 rounds, so the rounds are the practice time divided by 60 seconds.
2. Only practice done on the website counts. Scores typed from paper do not. The Jr.MCWC score sheet is separate and shows every round, typed or not.
3. The page opens on what the child practised most in the last 4 weeks.
4. The best score is the one with the most correct answers. If two are equal, the one with fewer mistakes wins. The three best scores look at the last 26 weeks. Weeks run Monday to Sunday, in India time.
5. The greens mean: under 3 rounds, 3 to 5, 6 to 9, and 10 or more.
6. A score is turned into a one-minute score, so a 30-second round and a 2-minute round can share one graph. Rounds under 20 seconds are too short for this and are left out of the graph, not out of the rounds.
7. The light and the dark bar can come from two different rounds of the same day: the one with the most attempted and the one with the most correct.
8. Flash Anzan has one answer in each try. There the bars show the tries and the right answers of the day.
9. Memoriad has a few long questions in a round. There the scores stay as they were made, not turned into one minute.

## Why it works this way
- **One type at a time,** because a total over all categories hides what is growing. The owner asked for this on 2026-12-24.
- **Rounds and scores, not percentages.** A child knows what "7 rounds" and "38/40" are. Questions are counted for one type only, so easy and hard ones are not mixed.
- **No weekly goal.** The owner asked for the number of questions in its place. The best scores are what a child tries to beat.
- **Two bars in one graph** show speed and correct answers together: the light part on top is what went wrong.
- **The charts are drawn by our own code.** Chart libraries are large, and the project avoids extra packages (ADR-014).

## The code
| File | Its job |
|---|---|
| `js/progress.js` | The page |
| `js/progressGrowth.js` | Dropdowns, questions, rounds, best scores, calendar, score graph |
| `js/practiceHistory.js` | Loads 26 weeks of the child's own website practice |
| `js/dashboardData.js` | Loads attendance, the score sheet and resources |
| `js/dashboardComponents.js` | The score sheet |

## Good to know
- Switch: `progress` for the page (default in the code: everyone).
- The skills section is no longer on this page. Staff still see it on [Student details](../teacher/student-detail.md), and the child has [Fix my weak spots](skills.md) if that is switched on.
- "Total time" in the score sheet leaves out rounds that were only partly done, because less work takes less time.

---
[All guides](../README.md)
