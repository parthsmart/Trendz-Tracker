# Streaks, to-dos and shields

## What is a streak?
The number of days in a row that count.

## When does a day count?
- **You have tasks today:** all of them must be done.
- **You have no tasks today:** any saved practice counts.
- **Staff:** any practice counts. They have no tasks.

"Your tasks" are the tasks for all students, for your level, or for you by name. [How tasks are given](../teacher/todos.md).

So a child who did 50 rounds but skipped one task has **not** kept the streak. This is the question parents and students ask most. It is on purpose: the streak rewards doing what the teacher asked.

## Shields
- Every 7th day in a row gives a shield.
- You can hold **one** at a time.
- If you miss a day, the shield is used by itself and the streak stays. It does not grow that day.
- Without a shield, the streak goes back to 0. Your best streak is remembered forever.

**Example.** Days 1 to 7 done: streak 7 and a shield. Day 8 missed: the shield is used, the streak stays 7. Day 9 done: 8. Day 10 missed: back to 0.

## Why shields?
Children get ill and have exams. Without them, one bad day after 60 good ones makes a child give up. More than one shield would make the streak mean less.

## Today is never "missed" yet
Until midnight, an unfinished today does not break anything. It is only not counted so far.

## Why the past does not change
When a day is over, a nightly job writes down for each student how many tasks there were and whether all were done. If you change the tasks tomorrow, yesterday stays as it was. The job is part of the nightly backup run, so if that run fails for some days, streaks are one of the first things to check.

## What does not count
- The tasks that Graduate, Master and Grandmaster students add [for themselves](../student/student.md). The practice they do for them is saved as usual, but a day needs the teacher's tasks. With no teacher's tasks, that practice counts like any other.
- [Homework](../teacher/homework.md), which never touches the streak.
- Calling Rounds and the abacus, because nothing is saved.
- Reading resources or watching lectures.

## Where in the code
Database functions `streak_for`, `streak_day_counts` (latest version in `supabase/migrations/70_staff_practice.sql`) and `streak_calc` (latest version in `supabase/migrations/74_fast_reads.sql`), `todo_for`, `is_daily_task_recipient` (latest version in `supabase/migrations/81_task_audience_own_tasks.sql`), and the table `daily_todo_log`. The reasons are in ADR-013.

---
[All guides](../README.md)
