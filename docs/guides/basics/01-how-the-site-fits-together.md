# How the site fits together

If you read only one guide, read this one.

## The four parts
```
Your browser  ──────►  Vercel (web pages + small server programs)
     │                        │
     └────────►  Supabase  ◄──┘
        (database, sign in, live updates, private files)
```

| Part | Simple meaning | Where in the code |
|---|---|---|
| **Pages** | What you see. HTML for the words, CSS for the look, JavaScript for what happens | `pages/`, `css/`, `js/` |
| **Server programs** | Small programs that run on Vercel for jobs a browser must not do | `api/` |
| **Database** | Where everything is kept, with rules about who may see what | `supabase/migrations/` |
| **Shared rules** | Rules needed by both the page and the server | `shared/` |

## Who does which job?
- **The page asks the database directly** for most things. It is quick, and the database itself checks permission.
- **The page asks a server program** when a secret is needed: making questions and hiding answers, creating a login, sending an email.
- **The database decides** anything that must be fair: streaks, ranks, XP, dates.

A good question for any new feature is: *"Would it matter if a clever student changed this in their own browser?"* If yes, it belongs in the database or on the server.

## Why no React or other framework?
The site is plain HTML, CSS and JavaScript (ADR-001 in `docs/DECISIONS.md`). Each page is a normal file. Pages are light, there are few outside packages that can break, and you can open one file and follow it. The price is that some things, such as redrawing a list, are written by hand.

## Why are some server addresses missing from the `api` folder?
Our Vercel plan allows 12 server programs. So a few addresses share one file, and `vercel.json` connects them:

| Address | Really handled by |
|---|---|
| `/api/lectures` | the live-class file |
| `/api/fee-notify` | the weekly-report file |
| `/api/usage` | the config file |
| `/api/jmcwc-drive-sync` | the jmcwc file |

Files in `api/` that begin with `_` are helpers and do not count.

## Read next
[What happens when a page opens](02-what-happens-when-a-page-opens.md)

---
[All guides](../README.md)
