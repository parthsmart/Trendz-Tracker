# Sign-in page

**Address:** `/index.html` · **Who opens it:** every student and every member of staff

## What it is for
One door for everybody. There is no separate admin login: you type your ID and password, and the site sends you to the home page for your role.

## How it works
1. **You type an ID and a password.** The page tidies small slips, so `bar01` or `bar 1` becomes `BAR_01`.
2. **The ID is matched to an account.** The sign-in system (Supabase Auth) works with email addresses, but children do not have one. Behind the scenes every ID belongs to an internal address that is not a real mailbox. A database function, `login_email_for`, turns the ID into that address. IDs from before the new format still work.
3. **Supabase checks the password** and gives the browser a signed pass, called a token. Our own code never stores the password.
4. **The page reads your profile** (name, role, level, centre, active or not) from the `profiles` table.
5. **It checks that you may come in.** A switched-off account, or a centre that is suspended or archived, stops here with a message that says why.
6. **It sends you to your home.** Student: Today page. Teacher: Teacher overview. Centre head or vice head: Centre page. Director or owner: Overview.

If you are already signed in, the page skips the form and does step 6 at once.

## Why it works this way
- **IDs instead of emails:** we should not ask children for an email they do not have. The reasoning is ADR-002 in `docs/DECISIONS.md`.
- **No "forgot password" email:** there is no mailbox to send it to. A teacher or head sets a new password instead.
- **The profile is kept for a short time in the tab,** so every page does not wait for the same question again. It is checked again soon after, so switching someone off still takes effect.
- **"Return to" links are limited.** After sign in, the site will only send you on to a live class room link. Accepting any address would let someone make a Trendz link that ends on a fake site.

## The code
| File | Its job |
|---|---|
| `index.html` | The form |
| `js/auth.js` | Tidies the ID, signs in, reads the profile, picks the home page, signs out |
| `js/guard.js` | The check every other page runs when it opens |
| `js/roles.js` | List of roles and their rank |
| `js/pwaInstall.js` | The "install app" button |
| `js/config.js`, `js/supabaseClient.js` | Which database to talk to, and the connection |

## Data
| Name | What it does |
|---|---|
| `login_email_for` (database function) | ID to internal sign-in address |
| `my_centre_status` (database function) | Is my centre active? |
| `my_account_status` (database function) | Why is my account paused? |
| `profiles` (table) | Name, role, level, centre, active |

## Good to know
- A message about a wrong password does not say whether the ID exists. Telling strangers which IDs are real would help them guess.
- "Paused because of no practice" and "switched off by staff" are different states with different messages. The no-practice rule works only while its owner switch is on.
- On a developer's own computer without a database, the page offers demo accounts. The live site never does. See [Demo mode](../basics/19-demo-mode.md).
- More detail: [Sign in and login IDs](../basics/03-sign-in-and-ids.md) and [What happens when a page opens](../basics/02-what-happens-when-a-page-opens.md).

---
[All guides](../README.md)
