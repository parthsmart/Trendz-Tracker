# Saving scores and verification

## Two kinds of score
| | Done on the site | Typed from paper |
|---|---|---|
| Label | Recorded by the site | Logged offline |
| Marked by | Server | The student |
| Verified | At once | When a teacher checks |
| Can be a record or personal best | Yes | No |
| XP | At once | After verifying |

A database rule sets the label. A student cannot write a typed score and call it a site score.

## The life of a typed score
1. The student saves it and can change it for 7 days.
2. A teacher **flags** it ("please check this"). It stays open for the student.
3. A teacher **verifies** it. It is locked and gives XP.
4. If it is still wrong, staff **correct** it with a reason.

## Why lock it?
Otherwise a child could have 45 checked and then change it to 95.

## Why keep a history?
Every verify, flag and correction is written in `result_audit` with the old value, the new value, who did it and why. If a parent asks "why did this score change?", there is an answer. Nobody can edit this history from the site.

## Saving two things together
Some actions change several tables, for example a test and its sections. They go through one database function with "atomic" in its name. Either everything is saved or nothing is. Without this, a lost connection could leave a test with no sections.

## Pressing Save twice
Slow internet makes people press again. So the database has rules such as "one score for each category in a round" and "one mark for each student in a session". The second press updates the first or is ignored.

## Where in the code
`js/review.js`, `js/recordSource.js`, `supabase/migrations/06_phase4a_review_audit_and_attendance.sql`

---
[All guides](../README.md)
