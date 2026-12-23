# How the database keeps data private

## The idea
Think of a library where the librarian checks your card for **every single book**, not only at the front door. This is called **Row Level Security** (RLS). Each table has rules, and each row is checked before it is given out.

For scores the rule reads like this:

> You may see this row if it is yours, or if you are an owner or director, or if you are a teacher with permission and this student is assigned to you.

If a student's browser asks for *all* scores, the answer is only their own. There is no error. The others simply do not exist for them.

## Why not check in the page?
Because the page runs on the visitor's computer, where everything can be changed. A rule in the database works for our pages, for a changed page, and for a page someone writes next year and forgets to protect.

## Then how can a leaderboard show other children?
Through a **database function**. It runs with more rights inside the database, but gives back only what it was written to give: rank, short name, score. The student gets the answer without ever getting the rows.

So there are two ways to data:

| Way | In the code | Use |
|---|---|---|
| Read a table | `.from('results')` | Rows the rules already allow |
| Call a function | `.rpc('leaderboard')` | Answers that need more data, or changes that need checks |

Such a function must check the caller itself, because the row rules do not apply inside it. When you review a new one, look for that check first.

## Two keys
- **The public key** is in the browser. It is meant to be seen and can do only what the rules allow.
- **The service key** passes over all rules. It exists only on the server. It must never be in a page, in the code or in a message.

## Three rules for new tables
1. Turn RLS on in the same migration that creates the table.
2. Give students no right to write if the number matters. Use a function.
3. Test it as a student, a teacher of another student and a head of another centre.

## Where in the code
`supabase/migrations/`, `docs/DATA.md`, `docs/CONSTRAINTS.md`

---
[All guides](../README.md)
