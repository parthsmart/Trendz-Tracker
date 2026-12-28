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

## Which address do they come from?
The institute's Gmail account, under the name "Trendz Tracker". Replies go to that Gmail.

The site signs in with an **app password**, a separate password that Google makes for one app. It is kept only in Vercel, as `GMAIL_USER` and `GMAIL_APP_PASSWORD`. If emails stop with "sign-in refused", make a new app password, save it there and redeploy. Changing the Google password cancels app passwords.

**Why not Resend?** Resend is an email service that needs a web domain we own. Without one it delivers only to the owner of the Resend account, so centre heads got nothing. The code still knows Resend: remove the two Gmail settings and it is used again.

## Why is WhatsApp not automatic?
Sending automatically needs a paid business account, and parents' phone numbers would have to be stored. Instead the site prepares the text and you choose the chat. We keep no numbers.

## Jobs without a clock
Leagues, star of the month and tournaments are finished by the **first person who looks** after they are due. It happens exactly once, and no timer can fail. For leagues and awards, the first look of each day does the check; everyone after that only reads the result, so a busy evening does not repeat the work.

## Where in the code
`api/weekly-report.js`, `api/_reportEmail.js`, `api/backup.js`, `api/_feeEmail.js`, `api/_gmail.js`

---
[All guides](../README.md)
