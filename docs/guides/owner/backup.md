# Backup

**Address:** `/pages/backup.html` · **Who opens it:** owners and directors

## What it is for
Copies of the data outside the database, in case something goes badly wrong.

## The four copies
| Copy | When | Good for |
|---|---|---|
| Google Sheet backup | Every night, about 2 AM India time | Automatic safety |
| Score sheet mirror | After the nightly backup | Reading scores in the old familiar layout |
| ZIP of all tables | When you press it | A quick copy |
| Full Excel | When you press it | The best one for restoring everything |

## How it works
1. The nightly job runs in short passes because server functions have a time limit. Each pass carries on where the last one stopped.
2. Small tables are written again in full. Large ones only get the new and changed rows.
3. The page shows the last run, how full the sheet is, and any table still waiting.
4. The Excel file is built from every table the database has, so a new table is included by itself.

## Why it works this way
- **Different places.** If the database company has a problem, the Google copy is still there. If Google does, you have the Excel file.
- **The mirror goes one way.** Editing the Google Sheet never changes the site.
- **Passwords are never in a backup.** After a full restore, people get new ones.

## The code
| File | Its job |
|---|---|
| `js/backup.js`, `js/fullBackup.js` | The page and Excel file |
| `api/backup.js`, `api/_google.js`, `api/_mirror.js` | Nightly job |
| `scripts/restoreFromBackup.js` | Puts an Excel backup back |

## Data
| Name | What it does |
|---|---|
| `backup_runs`, `backup_state` (tables) | What was done and how far |

## Good to know
- Download the full Excel about once a month and before big changes. **Keep it private:** it has every student's data and the exam answer keys.
- The steps to restore are in `docs/RESTORE.md`. More in [Backups](../basics/16-backups.md).

---
[All guides](../README.md)
