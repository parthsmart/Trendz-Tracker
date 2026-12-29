# Student home (Today)

**Address:** `/pages/student.html` · **Who opens it:** students only

## What it is for
It answers one question for a child: "What should I do today?" Everything else on it (XP, streak, duels, stars) exists to make coming back tomorrow feel worth it.

## What you see
Streak and shields, today's to-do tasks and homework side by side (My Day), practice tiles, coming up (tests, homework dates, live classes), my XP, the daily challenge, live duels, the league, the class card and stars of the month. Many of these blocks have their own feature switch, so not every student sees the same page.

## How it works
1. `js/guard.js` checks who you are. The page then uses **your own** ID from the sign-in. It never reads a student ID from the address bar, so changing the link cannot show another child.
2. `js/homeBundle.js` asks the database **one question** that brings the answers for almost every card: streak, to-do list, recent results, XP, league, coming up and more. Before, the page asked about 30 separate questions.
3. Each card takes its part from that answer. If one part is missing, that card asks for itself, so the rest of the page still works. If the database is too busy for the big question, the page waits a moment and tries once more. Only then do the cards ask for themselves, a few at a time, so that a busy database is not made busier.
4. Practice tiles are drawn once at the start, then again when your [practice access](../basics/14-practice-access.md) is known, so a mode your teacher closed disappears.
5. Special cards appear only at the right moment: a nudge when you have not practised for some days, and, if their switches are on, a calm night layout (10 pm to 5 am) and a "for parents" card on Sunday evening.

## My own tasks (Grandmaster only)
These students also see **+ Add my own task** in My Day. They choose a type, an activity and how many times a day.
- The task comes back every day until they press **Remove**. They can have up to 10.
- It is marked "My own" and ticks by itself when matching practice is saved that day.
- It is extra: the teacher's tasks stay.
- **It counts for the streak.** The day counts when any one own task is finished, even if the teacher's tasks are not. An unfinished own task never breaks a day that counts anyway.
- A finished task that is removed the same day still counts for that day. The practice must be saved on the day itself.
- Graduate and Master students had own tasks until 29 December 2026. Theirs are kept but not shown, and come back if the student becomes Grandmaster.
- The number beside "My Day" counts the teacher's tasks and own tasks together. With neither, it says "No tasks today".
- Only activities that are open in the student's [practice access](../basics/14-practice-access.md) are offered.
- The switch is `own_tasks` (starts on for everyone).

## Why it works this way
- **The database works out the streak and the to-do ticks.** If the browser did it, changing the phone's date could repair a broken streak.
- **One question instead of thirty** saves many trips to the database, which matters most on a slow phone line and when many students arrive together.
- **Each card can still ask for itself,** so one broken part never empties the page.

## The code
| File | Its job |
|---|---|
| `js/student.js` | Runs the page, decides the order |
| `js/homeBundle.js` | Asks the one big question and hands out the parts |
| `js/dashboardData.js` | Prepares the main data |
| `js/studentHome.js` | My Day, tiles, Coming up |
| `js/ownTasks.js` | The student's own tasks: the form, adding and removing |
| `js/dashboardComponents.js` | Streak and to-do cards |
| `js/xpRewards.js`, `js/homeGamify.js` | XP card, daily challenge, stars |
| `js/liveDuelHome.js`, `js/arenaHome.js`, `js/myClassCard.js` | Duels, league, class cards |
| `js/inactivity.js`, `js/nightOwl.js`, `js/sundayParents.js`, `js/feeBanner.js` | The special-moment cards |

## Data
| Name | What it gives |
|---|---|
| `student_home_bundle` | Most of the answers below in one go |
| `streak_for`, `todo_for` | Streak, today's tasks |
| `my_own_tasks`, `add_own_task`, `remove_own_task` | The student's own tasks (table `student_own_tasks`) |
| `results_with_target` (view) | Recent results with the target for each |
| `my_xp_summary`, `daily_challenge_board`, `star_of_month`, `arena_summary` | Game cards |
| `my_live_duels`, `live_duel_online_players` | Who can be challenged now |
| `my_weekly_tests`, `get_eligible_live_classes_for_student` | Coming up |

## Good to know
- With tasks set for today, the streak grows only when **all** of them are done, or, for Grandmaster students, when one own task is. With no tasks, any practice counts. See [Streaks and to-dos](../basics/09-streaks-todos-shields.md).
- Pausing after 7 days without practice happens only while the owner's switch `auto_pause_idle` is on (default in the code: off). Graduate, Master and Grandmaster students are never paused. Staff can also turn it off for one student. A warning to practise shows in the last 3 days, but not to students who are never paused.
- For developers: a new card with its own database function belongs in `student_home_bundle` and in the list in `js/homeBundle.js`.

---
[All guides](../README.md)
