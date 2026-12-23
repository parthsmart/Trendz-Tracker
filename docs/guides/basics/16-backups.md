# Backups

## What can go wrong, and what helps
| Problem | What helps |
|---|---|
| A student was deleted by mistake | Restore on the [Students](../teacher/students.md) page |
| A wrong import | Undo the import |
| A bad change to the database | The copies taken before every migration |
| The whole database is lost | The full Excel file |
| You only want to read old scores | The Google Sheet mirror |

## What runs by itself
Every night at about 2 AM India time, a job copies the data to a private Google Sheet. It also writes a readable score sheet for each student and closes the to-do list of the day before.

## Why in small steps
A server program may run for only about a minute. The job works for a few seconds, notes where it stopped, and continues. If it is cut off, it carries on from the note instead of starting again.

## Why small tables are copied in full and large ones only partly
Categories are a few dozen rows, so copying all is simple and always right. Scores are many thousands. Copying them all every night would be slow and soon fill the sheet, so only new and changed rows are added.

## What you should do yourself
1. Once a month, download the **full Excel** from the [Backup page](../owner/backup.md).
2. Keep it somewhere private that is not the same Google account.
3. Look for the "backup is old" warning on the Overview page.

A backup that has never been tested is only a hope. The steps for restoring are in `docs/RESTORE.md`, and `docs/OUTAGE-PLAN.md` says what to do when a service is down.

## What is not in a backup
Passwords. After a full restore, people need new ones. Who is online right now is not saved either: it is out of date after a minute and fills itself again.

---
[All guides](../README.md)
