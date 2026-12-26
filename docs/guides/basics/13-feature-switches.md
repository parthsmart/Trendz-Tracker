# Feature switches

## What they are
Light switches for parts of the site: **Everyone**, **Beta** (picked students and centres), **Only me** (the owner) and **Off**. The owner changes them on [the switches page](../owner/feature-switches.md).

## Why we use them
- **Safe trying.** New things go to the real site as "Only me" first.
- **Trying with a few.** Next comes Beta: one centre or a few students use it for real before everybody does.
- **A fast stop.** A problem is one tap away from being hidden, with no release.
- **Release and launch are separate.** Code can be ready on Monday and shown to children on Friday.

## How they work
1. The list and the starting positions are in `shared/featureFlags.js`.
2. The real positions are in the database.
3. Each page loads them, remembers them for a short time, and hides what is off together with every link to it.
4. For a beta, the database works out the answer for the person asking. A student is only told "on" or "off", never that it is a beta or who else is in it.
5. For features such as live classes, duels, the store and homework, the database or server also refuses to save, so hiding is not the only protection. Plain practice and reading pages are only hidden.

## "I turned it on, but the student cannot see it"
- The page uses the last known positions first and gets the new ones in the background. Wait a minute or open another page.
- If the switch is on Beta, check that the student or their centre is picked.
- Check [practice access](14-practice-access.md). A switch opens a feature; access closes it for one level or student. Both must say yes.

## Adding a switch
1. Add it to `shared/featureFlags.js`, normally as `owner_only`.
2. Add the row in a migration.
3. Mark the part of the page with `data-feature="your_key"`, or check it in code.
4. Check it on the server too, if the feature saves something.

More in `docs/feature-flags.md`.

---
[All guides](../README.md)
