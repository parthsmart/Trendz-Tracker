# India time

## The problem
"Today" is harder than it looks. Servers use world time, which is 5½ hours behind India. At 2 AM in Baran the server still thinks it is yesterday. And a phone's clock can be wrong, or changed on purpose to save a streak.

## The rule
**The database says what day it is, in India time.** The function is `today_ist()`. Streaks, to-dos, "today's score", the daily challenge and leaderboard weeks all use it.

## What follows from it
- A round finished at 11:58 PM counts for that day, and at 12:02 AM for the next.
- A student travelling abroad still has an Indian day.
- Changing the phone's date does nothing.
- When you log a paper score for today, the page sends **no date**. The database fills it in.
- Weeks run from Monday to Sunday.

## Paper scores from earlier days
They can be entered up to 7 days back. This helps a child who was away and stops someone filling in a whole month at once.

## For anyone changing the code
- Do not use `new Date()` to decide what day it is for anything that is saved.
- Use the database date, or the India helpers in `js/timeUtils.js` and `js/periods.js`, for showing dates.
- Scheduled jobs in `vercel.json` are written in world time. 20:30 there is 2 AM in India.

The decision is ADR-007 in `docs/DECISIONS.md`.

---
[All guides](../README.md)
