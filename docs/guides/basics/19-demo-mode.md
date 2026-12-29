# Demo mode

## What it is
A pretend version of the site with invented students. It has no database behind it and is for developers who want to try things safely.

## When does it start?
Only on a developer's own computer (or a preview machine), and only when no database is set up. On the live site it cannot start. If the live site has no database settings, it shows an error message instead of pretend data.

## Why so strict?
Imagine the real site losing its settings and quietly showing invented scores. Parents would see false numbers. An error is much better than a convincing lie.

There are two protections:
1. The page checks the address before it uses demo data.
2. When the live site is built, the demo file is replaced by an empty one, and the build stops if the database settings are missing.

## Why much of the code has two paths
You will often see:

```js
if (isDemoMode()) { /* pretend data */ } else { /* real database */ }
```

When you change what the real path returns, change the demo path too, or browser tests will show something else.

## Trying it
```
PORT=3100 npx tsx server.ts
```
Then open `http://localhost:3100`. The sign-in page shows the demo accounts. They all share one made-up password, `DEMO_PASSWORD` in `js/auth.js`. It never works on the live site.

## Where in the code
`js/demoDb.js`, `js/demoDbStub.js`, `js/config.js`, `vite.config.ts`, ADR-006

---
[All guides](../README.md)
