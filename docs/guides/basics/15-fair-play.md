# Fair play

## The idea: learning first
Some of our students are extremely fast. A strict computer would call them cheats. So the system is careful:

| The result is | What happens |
|---|---|
| Normal | Saved |
| Surprising | Saved, and a teacher takes a look |
| Impossible for a human | Refused |

## What makes a result surprising?
- Very little time for each question.
- The browser's time and the server's time do not match.
- A sudden jump far above that student's own best.

The limits depend on the practice, because one second is slow for some sums and incredible for others. Owners and directors can adjust them.

## What the student sees
"Under review", with a kind message. Never "you cheated", because we do not know that.

## What the teacher decides
[Approve or not counted](../teacher/fair-play.md). A result that is not counted keeps its row but loses its XP and its place on record boards. The decision is recorded and can be reversed.

## Why keep a result that is not counted?
Because people make mistakes. If the row were deleted, nobody could check the decision or undo it.

## Staff
Staff practice is never sent for review. It earns no XP, so there is nothing to protect.

## Where in the code
`shared/fairPlay.js`, `api/_fairPlay.js`, `supabase/migrations/42_fair_play_guardrails.sql`

---
[All guides](../README.md)
