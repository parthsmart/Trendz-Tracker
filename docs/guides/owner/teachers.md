# Teachers

**Address:** `/pages/teachers.html` · **Who opens it:** owners and directors

## What it is for
Create teacher accounts, decide what each may do, and choose their students.

## How it works
1. Creating a teacher goes through the server, which makes the login and gives an ID such as `BAR_T02`.
2. **Permissions** are separate ticks: view students, mark attendance, correct attendance, review scores, request corrections, manage tasks, manage tests, reports, announcements, resources and plan live classes.
3. **Assignments** choose which students the teacher sees. Saving replaces the whole list in one step.
4. The log shows who changed what, and when.

## Why it works this way
- **Permission and assignment both have to say yes.** "Review scores" without students shows an empty list. Students without the permission cannot be reviewed.
- **Planning live classes is off at first** because rooms use one shared paid account.
- **Password resets are recorded** (that it happened, never the password).

## The code
| File | Its job |
|---|---|
| `js/teachers.js` | The page |
| `api/manage-teacher.js`, `api/_teacherAdmin.js` | Create, change, log |

## Data
| Name | What it does |
|---|---|
| `teacher_permissions` (table) | The ticks |
| `teacher_student_assignments` (table) | Who teaches whom |
| `teacher_audit_log` (table) | The record |

## Good to know
- Centre heads do the same for their own centre on the [Centre page](../centre/centre.md).
- After switching a teacher off, give their students to someone else, or nobody will see their alerts.

---
[All guides](../README.md)
