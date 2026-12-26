# Homework

**Address:** `/pages/homework.html` · **Who opens it:** teachers with permission, owners and directors

## What it is for
Set a piece of work with a due date, for the whole class or for some students, and see who did it.

## How it works
1. Choose the activity and its settings (time, digits, speed), the students and the due date.
2. The student sees a card on their home page. Starting from the card links the practice to the homework.
3. Work on the site is marked done by the server. Paper or custom work is marked done by the student and then checked by you.
4. With the "ticks itself off" switch on, matching practice done from the normal practice page counts too.

## Why it works this way
- **Homework does not affect streaks.** A child who forgot one homework should not also lose a 40-day streak.
- **Practice counts only once.** One round cannot finish two homeworks.
- **Settings are saved with the homework,** so changing something later does not change what was asked.

## The code
| File | Its job |
|---|---|
| `js/homework.js`, `js/homeworkData.js` | The page and data |
| `js/studentHomeworkView.js` | What the student sees |
| `api/_homework.js` | Links a round to its homework |

## Data
| Name | What it does |
|---|---|
| `homework_assignments`, `homework_completions` (tables) | Work set and work done |
| `submit_homework_completion`, `verify_homework_completion` | Say it is done, check it |
| `homework_auto_credit` | Finds matching practice |

## Good to know
- The switch `homework` in [Feature switches](../owner/feature-switches.md) hides homework from students and this page from staff, and stops new homework. What was set is kept.
- Switch: `homework_auto` (default in the code: only the owner). While it is off, tell students to start from the homework card.
- "All students" means all students assigned to you.

---
[All guides](../README.md)
