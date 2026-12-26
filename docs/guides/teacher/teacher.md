# Teacher home (Overview)

**Address:** `/pages/teacher.html` · **Who opens it:** teachers; owners and directors can look

## What it is for
It tells a teacher in half a minute who needs them today: who has not practised, whose score must be checked, and which test is coming.

## How it works
1. One database function, `teacher_get_overview`, returns the lists. It only looks at students **assigned to you**.
2. "Slipping away" lists students with 3 to 6 days without practice. A button opens WhatsApp with a friendly message for the parent. You pick the chat yourself.
3. Live classes that you teach are shown with a Start button.
4. If switched on, achievement alerts show new badges and level-ups, and you can send a cheer.

5. The number cards at the top open Review and Weekly tests. Every other tool (Tasks, Homework, Announcements, Reports, Community) is in the menu, under More.

## Why it works this way
- **No row of shortcut tiles.** They repeated the menu, so they were removed.
- **Days 3 to 6** are early enough to win a child back. Waiting longer usually means they have left.
- **No parents' phone numbers are stored.** WhatsApp already has them, and what we do not keep cannot leak.
- **Assigned students only.** The rule is in the database, so the page could not show others even by mistake.

## The code
| File | Its job |
|---|---|
| `js/teacherOverview.js`, `js/staffHome.js` | The page |
| `js/slippingAway.js` | The 3 to 6 day list and message |
| `js/achievementAlerts.js` | Alerts and cheers |

## Data
| Name | What it does |
|---|---|
| `teacher_get_overview` | The lists |
| `inactivity_overview` | Last practice day of each student |
| `teacher_student_assignments` (table) | Who teaches whom |

## Good to know
- An empty page nearly always means no students are assigned yet. A head does that on the [Centre page](../centre/centre.md), or an owner on [Teachers](../owner/teachers.md).
- Pausing after 7 days without practice happens only while the owner's switch `auto_pause_idle` is on (default in the code: off). Graduate, Master and Grandmaster students are never paused. You can also turn it off for one student on [Students](students.md).

---
[All guides](../README.md)
