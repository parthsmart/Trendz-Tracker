# Monthly report

**Address:** `/pages/monthly-report.html` (the old address `/pages/report.html` sends you here) · **Who opens it:** students for themselves, teachers for their students, owners and directors for anyone

## What it is for
One page about one month that a parent can read, print or get on WhatsApp.

## How it works
1. You pick a month. Staff also pick a student.
2. One database function, `student_month_report`, checks that you may see that student and returns every number for the month.
3. The page only lays the numbers out. It does not calculate them.
4. Print uses the browser's own print. The PDF is built in the browser. WhatsApp opens with a short summary ready to send.

## Why it works this way
- **One function for all numbers** means the report, the leaderboard and the teacher's page agree.
- **The permission check is inside the function,** so choosing another student's ID in the link does not work.
- **The PDF is made on your device,** so reports about children are not stored on a server.

## The code
| File | Its job |
|---|---|
| `js/monthlyReport.js` | The page |
| `js/monthlyReportData.js` | Loads the report |
| `js/reportMessage.js` | The WhatsApp text |
| `pages/report.html` | Only a redirect, kept for old links |

## Good to know
- The switch `monthly_report` in [Feature switches](../owner/feature-switches.md) closes this page for students and staff.
- The current month is still filling up, so its numbers change every day.
- Excused absences are left out of the attendance percentage.

---
[All guides](../README.md)
