# How a change reaches the live site

## The road
```
Working branch  →  pull request  →  main  →  release pull request  →  Test-branch  →  live site
```

**Watch the name:** the live site is built from the branch called `Test-branch`. The name is historical. Do not change that setup.

- Merging into `main` does **not** change the live site.
- Merging `main` into `Test-branch` does. Vercel then builds it in about a minute.

## Why two steps?
`main` collects finished work. The release is a separate decision, so you can choose the moment, for example not during a test on Sunday.

## Changes to the database
A database cannot simply be replaced like a page, because it holds real data. Each change is a numbered file in `supabase/migrations/`, for example `77_fast_row_rules.sql`.

1. Copy the affected tables first.
2. Run the file on the live database.
3. Release the pages that need it.

**The database goes first,** because new pages may need new functions. A good migration also still works with the old pages, so nothing breaks in the minutes between.

Most migrations also have a matching file in `supabase/rollbacks/` that takes them back.

## Going back
- **Pages:** Vercel can put the previous version back in seconds.
- **Feature:** turn off its switch.
- **Database:** use the rollback file, carefully.

`docs/ROLLBACK.md` has the details.

## The Cloudflare test copy
The folder `cloudflare/` can put a second copy of the site on Cloudflare, a different hosting company, to try it out. It is **not** the live site. It uses the practice (staging) database, refuses the live one, and runs no automatic jobs. In the December 2026 trial, sign-in and practice worked, but it was slower than the live site on the one Jio connection we measured. `docs/CLOUDFLARE.md` has the details.

## Before a release
```
node --test tests/*.test.js
npm run build
```
Then look at the changed page on a computer and at phone size.

---
[All guides](../README.md)
