# Emails and automatic jobs

## Jobs with a clock
| Job | When (India time) | What it does |
|---|---|---|
| Backup | Every night, about 2 AM | Copies data, updates the score sheets, closes yesterday's to-dos |
| Weekly report | Sunday, about 9 PM | Emails the week's summary to the owner and to the heads of each centre |
| Pause inactive students | Every night, just after midnight | Only when its switch is on. Never Graduate, Master or Grandmaster students, or students staff have excused |

The first two are started by Vercel (`vercel.json`). The third is started inside the database.

## Why the weekly email cannot arrive twice
Before sending, the job writes "sending the report for this week". The database allows only one such line for each week and centre. If the job starts twice, the second one stops.

## Who may start these jobs?
Only the scheduler, which knows a secret, or a signed-in owner or director from the site.

## Emails the site sends
- Weekly report.
- "New fee claim" to the people the owner chose.
- Fee receipt, only if the student's account has a real email.

Students normally get no emails, because their accounts have no mailbox.

## Why is WhatsApp not automatic?
Sending automatically needs a paid business account, and parents' phone numbers would have to be stored. Instead the site prepares the text and you choose the chat. We keep no numbers.

## Jobs without a clock
Leagues, star of the month and tournaments are finished by the **first person who looks** after they are due. It happens exactly once, and no timer can fail. For leagues and awards, the first look of each day does the check; everyone after that only reads the result, so a busy evening does not repeat the work.

## Where in the code
`api/weekly-report.js`, `api/_reportEmail.js`, `api/backup.js`, `api/_feeEmail.js`

---
[All guides](../README.md)
