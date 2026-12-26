# Overview (owner and director home)

**Address:** `/pages/admin.html` · **Who opens it:** owners and directors

## What it is for
The whole institute at a glance: how many practised today, who needs attention, and whether the backup is healthy.

## How it works
1. One database function, `admin_overview`, returns a row for each student with streak, accuracy and last entry already worked out.
2. The page adds up the totals and lets you search, filter and sort. 25 students are shown on a page.
3. "Needs attention" means an active student with no entry for 3 days or more.
4. `practice_pulse` compares this week with last week for each centre.
5. Streak milestones (25, 50, 100, 200 days) give you a message ready to send.
6. You can preview the weekly email and send it now.
7. A warning appears when the last backup is more than two days old.


Attendance, Review, Weekly tests, Live classes and Homework are in the menu, and Student access is in [Settings](settings.md). They are not repeated as tiles on this page.

## Why it works this way
- **One big question, not one for each student.** Asking 30 times would be slow with 30 students and hopeless with 3,000.
- **The database works out streaks and accuracy** so that this page, the student's page and the email agree.
- **The preview** is there because an email cannot be taken back.

## The code
| File | Its job |
|---|---|
| `js/adminOverview.js` | The page |
| `js/practicePulse.js`, `js/centreColumn.js` | Weekly comparison, centre names |
| `api/weekly-report.js`, `api/_reportEmail.js` | The weekly email |

## Data
| Name | What it does |
|---|---|
| `admin_overview`, `admin_milestones`, `practice_pulse` | The numbers |
| `report_log`, `backup_runs` (tables) | Emails sent, backups done |

## Good to know
- "Admin" in file names means owner or director. It is a word from before there were several centres.
- "Entered today" means India time, wherever you are.
- To look after one centre, open it from [Network](network.md).

---
[All guides](../README.md)
