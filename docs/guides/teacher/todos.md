# Tasks (daily to-do)

**Address:** `/pages/todos.html` · **Who opens it:** teachers with permission, owners and directors

## What it is for
Decide what students should do **every day**. These tasks appear in My Day and decide the streak.

## How it works
1. Choose the type (Basics, Flash, Elements, Memoriad, Jr.MCWC), a specific activity if you like, and how many times.
2. Under **Who gets this task?** leave "All students", or choose "Choose levels or students" and tick the boxes (see below).
3. The task and the list of students are saved in one step.
4. From then on the database ticks the task by itself when it sees matching practice that day.
5. At the end of the day the result of each student is written down, so later changes to tasks do not rewrite the past.

## Who gets a task
| You are | You can tick |
|---|---|
| Owner or director | Whole levels, single students, or both together. Or leave it for all students |
| Teacher | Only students assigned to you. A level's box ticks all of **your** students in that level |

- Press **Students** beside a level to open it and tick single students. The search box finds a student by name or ID.
- A level ticked by the owner stays a **level**: a student who joins or moves up to it later gets the task by themselves, and a student who leaves it stops getting it.
- If you untick one student in a ticked level, the level becomes a list of its other students, by name. New students of that level are then not added.
- The "Who gets it" column shows the choice, for example "Master and 2 students".

**Example.** Tick Level 1 and Level 2 for an easy Basics task, and Master and Grandmaster for a hard Flash Anzan task. Each student sees only the task for their ability.

## Why it works this way
- **Students cannot tick a task themselves.** Only real practice ticks it.
- **All tasks must be done** for the day to count in the streak. So set few tasks: three short ones done daily beat eight that nobody finishes.
- **Saved in one step** means there is never a task without students because the internet dropped halfway.

## The code
| File | Its job |
|---|---|
| `js/todos.js`, `js/todoForm.js` | The page and its rules |
| `js/audiencePicker.js` | The tickbox menu of levels and students |
| `js/todoProgress.js` | "2 of 3 done" texts |

## Data
| Name | What it does |
|---|---|
| `daily_tasks`, `daily_task_recipients` (tables) | Tasks and who gets them. Ticked levels are in the column `levels` |
| `save_daily_task_atomic` | Saves both together |
| `is_daily_task_recipient` | Does this student get this task? Looks at names and ticked levels |
| `todo_for` | What is done today |
| `daily_todo_log` (table) | The record of past days |

## Good to know
- To-do and [homework](homework.md) are different. To-do repeats every day and feeds the streak. Homework has a due date and never touches the streak.
- Turning a task off keeps its history.
- Grandmaster students can also add [their own tasks](../student/student.md). Those are not on this page. One finished own task makes the day count for their streak, even if your tasks are not all done. My Day still shows which of yours are open.

---
[All guides](../README.md)
