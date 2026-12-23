# Tasks (daily to-do)

**Address:** `/pages/todos.html` · **Who opens it:** teachers with permission, owners and directors

## What it is for
Decide what students should do **every day**. These tasks appear in My Day and decide the streak.

## How it works
1. Choose the type (Basics, Flash, Elements, Memoriad, Jr.MCWC), a specific activity if you like, a level or named students, and how many times.
2. The task and the list of students are saved in one step.
3. From then on the database ticks the task by itself when it sees matching practice that day.
4. At the end of the day the result of each student is written down, so later changes to tasks do not rewrite the past.

## Why it works this way
- **Students cannot tick a task themselves.** Only real practice ticks it.
- **All tasks must be done** for the day to count in the streak. So set few tasks: three short ones done daily beat eight that nobody finishes.
- **Saved in one step** means there is never a task without students because the internet dropped halfway.

## The code
| File | Its job |
|---|---|
| `js/todos.js`, `js/todoForm.js` | The page and its rules |
| `js/todoProgress.js` | "2 of 3 done" texts |

## Data
| Name | What it does |
|---|---|
| `daily_tasks`, `daily_task_recipients` (tables) | Tasks and who gets them |
| `save_daily_task_atomic` | Saves both together |
| `todo_for` | What is done today |
| `daily_todo_log` (table) | The record of past days |

## Good to know
- To-do and [homework](homework.md) are different. To-do repeats every day and feeds the streak. Homework has a due date and never touches the streak.
- Turning a task off keeps its history.

---
[All guides](../README.md)
