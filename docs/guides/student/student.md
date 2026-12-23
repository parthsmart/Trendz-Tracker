# Student home (Today)

**Address:** `/pages/student.html` · **Who opens it:** students only

## What it is for
It answers one question for a child: "What should I do today?" Everything else on it (XP, streak, duels, stars) exists to make coming back tomorrow feel worth it.

## What you see
Streak and shields, today's to-do tasks and homework side by side (My Day), practice tiles, coming up (tests, homework dates, live classes), my XP, the daily challenge, live duels, the league, the class card and stars of the month. Many of these blocks have their own feature switch, so not every student sees the same page.

## How it works
1. `js/guard.js` checks who you are. The page then uses **your own** ID from the sign-in. It never reads a student ID from the address bar, so changing the link cannot show another child.
2. `js/dashboardData.js` asks the database for the streak, to-do list, attendance and recent results together, not one after another.
3. The main cards are drawn as soon as that arrives. The extra cards load by themselves afterwards. If one of them fails, the rest of the page still works.
4. Practice tiles are drawn once at the start, then again when your [practice access](../basics/14-practice-access.md) is known, so a mode your teacher closed disappears.
5. Special cards appear only at the right moment: a nudge when you have not practised for some days, and, if their switches are on, a calm night layout (10 pm to 5 am) and a "for parents" card on Sunday evening.

## Why it works this way
- **The database works out the streak and the to-do ticks.** If the browser did it, changing the phone's date could repair a broken streak.
- **Many small cards instead of one big one** means a slow league table never delays the to-do list.

## The code
| File | Its job |
|---|---|
| `js/student.js` | Runs the page, decides the order |
| `js/dashboardData.js` | Fetches the main data |
| `js/studentHome.js` | My Day, tiles, Coming up |
| `js/dashboardComponents.js` | Streak and to-do cards |
| `js/xpRewards.js`, `js/homeGamify.js` | XP card, daily challenge, stars |
| `js/liveDuelHome.js`, `js/arenaHome.js`, `js/myClassCard.js` | Duels, league, class cards |
| `js/inactivity.js`, `js/nightOwl.js`, `js/sundayParents.js`, `js/feeBanner.js` | The special-moment cards |

## Data
| Name | What it gives |
|---|---|
| `streak_for`, `todo_for`, `attendance_summary` | Streak, today's tasks, attendance |
| `results_with_target` (view) | Recent results with the target for each |
| `my_xp_summary`, `daily_challenge_board`, `star_of_month`, `arena_summary` | Game cards |
| `my_live_duels`, `live_duel_online_players` | Who can be challenged now |
| `my_weekly_tests`, `get_eligible_live_classes_for_student` | Coming up |

## Good to know
- With tasks set for today, the streak grows only when **all** of them are done. With no tasks, any practice counts. See [Streaks and to-dos](../basics/09-streaks-todos-shields.md).
- Pausing after 7 days without practice happens only while the owner's switch `auto_pause_idle` is on (default in the code: off). Graduate, Master and Grandmaster students are never paused. Staff can also turn it off for one student. A warning to practise shows in the last 3 days, but not to students who are never paused.
- A faster way of loading this page (one combined request) has been built separately. Until it is released, the page works as described here.

---
[All guides](../README.md)
