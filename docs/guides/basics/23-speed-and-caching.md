# Speed, and why pages remember things

## Where the time goes
Mostly in waiting. Each question to the database travels there and back. Ten questions one after another take ten waits; asked together they take about one. So most speed work means **fewer questions, asked together**.

The student home page is the best example: it asks one big question, and each card takes its part of the answer. If the database is too busy to answer, the page waits a random moment before it tries again, so that hundreds of pages do not all come back in the same second.

## What is remembered, and for how long
| Thing | How long | Why it is safe |
|---|---|---|
| Your name and role | About a minute, then checked again | They seldom change |
| Feature switches | Used at once, fresh ones loaded behind | The server checks as well |
| Leaderboards | 60 seconds, forgotten after a round | Being a minute late is fine |
| Notifications | 60 seconds | Same |
| Practice access | A short time | The server checks when you start |
| Fonts | A year | They never change |
| Pictures and icons | A day | Give a changed picture a new name |
| Pages | Checked every time | A release shows at once |
| Code files | A year | Each release gives changed files a new name |

## What is never remembered
Anything in a race or a test, and anything about money. Being a minute late there would be wrong, not only late.

## "I changed it but still see the old one"
1. Wait a minute and reload.
2. For a picture, give the file a new name.
3. Close and open the installed app.
4. Check that the change was really released. In `main` is not yet live.

## Three more ideas in the code
- **Look up one, not all:** a question about one student should not read every student. The streak and the account check now read only that student's rows.
- **Late loading:** heavy parts, such as the 3D abacus or YouTube, load only when needed.
- **One question about rights for each request:** the database used to ask "is this person an owner?" for every row. Now it asks once and remembers for that request.

## Where in the code
`vercel.json`, `js/homeBundle.js`, `js/rpcCache.js`, `js/profileCache.js`, `js/featureFlags.js`, `api/_authCache.js`

---
[All guides](../README.md)
