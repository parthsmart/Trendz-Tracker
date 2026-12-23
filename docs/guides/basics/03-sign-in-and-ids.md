# Sign in and login IDs

## What the IDs mean
| Who | Looks like | Example |
|---|---|---|
| Student | centre code, number | `BAR_07` |
| Staff in a centre | centre code, T, number | `BAR_T02` |
| Owner or director | TZ, number | `TZ_01` |

The numbers go past 99 when needed: `BAR_100`.

## Why not emails?
Most students are children without an email. But the sign-in system needs something that looks like one. So each account has an internal address made from its ID, which is not a real mailbox. People never see it.

## Why IDs never change and are never reused
An ID is on paper, in WhatsApp messages and in a child's memory. If `BAR_07` were given to another child after someone left, the new child might open the old one's page. So the database keeps a counter for each centre and only counts up. Moving to another centre keeps the ID too.

## Why old IDs still work
The format changed in December 2026. The old ID was kept beside the new one, and the function `login_email_for` accepts both. Nobody was locked out by the change.

## Who hands out the number?
The database, not the page. If the page looked for "the highest number plus one", two teachers adding students at the same second would both get the same one. The database makes the second wait for the first.

## Forgotten password
There is no mailbox, so no email link. Staff set a new password. They cannot see the old one, and neither can we: only a scrambled form is kept, by Supabase.

## Where in the code
`js/auth.js`, `shared/userCodes.js`, `supabase/migrations/58_simple_user_ids.sql`

---
[All guides](../README.md)
