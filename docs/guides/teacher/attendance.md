# Attendance

**Address:** `/pages/attendance.html` · **Who opens it:** teachers with permission, owners and directors

## What it is for
Mark who came to a class or workshop.

## How it works
1. Create a session with a date, title and type.
2. Mark each student present, absent or excused. "Mark all present" is there to save time.
3. The page warns you if someone is still unmarked.
4. Saving sends all marks together. Saving again changes the old mark; it never makes a second one.

**Attendance % = present ÷ (present + absent).** Excused days are left out completely.

## Why it works this way
- **Excused does not count against a child.** Being ill is not skipping class.
- **One mark for each student and session** is a rule in the database, so double-clicking is harmless.
- **Attendance gives leaderboard points** (the number is set on [Competition settings](../owner/competition.md)), which rewards coming to class and not only screen practice.

## The code
| File | Its job |
|---|---|
| `js/attendance.js` | The page |

## Data
| Name | What it does |
|---|---|
| `attendance_sessions`, `attendance` (tables) | Sessions and marks |
| `teacher_save_attendance` | Saves all marks at once |
| `attendance_summary` | Works out the percentage |

## Good to know
- Marking and correcting are two separate permissions.
- Sessions cannot be deleted from this page, so past attendance is not lost.

---
[All guides](../README.md)
