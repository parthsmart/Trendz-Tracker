# Student details

**Address:** `/pages/student-detail.html?id=…` · **Who opens it:** teachers for their students, owners and directors

## What it is for
Everything about one student on one page: streak, tasks, score sheet, charts, skills and history. It is what you open before talking to a parent.

## How it works
1. The student's internal ID is in the link. The database checks that you may see that student. If not, the page says "not found".
2. The page uses the same building blocks as the student's own home page, so both of you see the same numbers.
3. From here you can send a private note, set [practice access](student-access.md) for just this student, or edit the name or level. Owners and directors can also move the student to another teacher or centre.

## Why it works this way
- **Practice is read only here.** Corrections belong on [Review](review.md), where every change is recorded with a reason.
- **The same code draws both views,** so a number can never be different for teacher and child.
- **"Not found" instead of "not allowed"** avoids telling a stranger that the student exists.

## The code
| File | Its job |
|---|---|
| `js/studentDetail.js` | The page |
| `js/dashboardData.js`, `js/dashboardComponents.js` | Shared with the student home |
| `js/skillPanel.js`, `js/skillsView.js` | Strong and weak skills |
| `js/profileEditor.js`, `js/moveStudent.js`, `js/studentMessages.js` | Edit, move, note |

## Data
| Name | What it does |
|---|---|
| `results`, `activity_results`, `jmcwc_attempts` (tables) | Practice |
| `profile_audit` (table) | Who changed name or level, and when |
| `move_student` | Change teacher or centre |
| `admin_send_student_message` | Private note |

## Good to know
- When a student moves, the ID, XP and history go with them. Heads change a student's teacher on the [Centre page](../centre/centre.md).
- A score sheet shows the fastest time in each row in blue. Total time leaves out partly done rounds.
- The skills section says how many skills are strong and which three to practise first, in the same words the child sees. It needs the `skill_heatmap` or `exam_readiness` switch. A skill with fewer than 5 answers is not judged.

---
[All guides](../README.md)
