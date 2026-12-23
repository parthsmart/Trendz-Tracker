# Feature switches

## What they are
Light switches for parts of the site: **Everyone**, **Only me** (the owner) and **Off**. The owner changes them on [the switches page](../owner/feature-switches.md).

## Why we use them
- **Safe trying.** New things go to the real site as "Only me" first.
- **A fast stop.** A problem is one tap away from being hidden, with no release.
- **Release and launch are separate.** Code can be ready on Monday and shown to children on Friday.

## How they work
1. The list and the starting positions are in `shared/featureFlags.js`.
2. The real positions are in the database.
3. Each page loads them, remembers them for a short time and hides what is off.
4. The database and server refuse to **save** anything for a feature that is off, so hiding is not the only protection.

## "I turned it on, but the student cannot see it"
- The page uses the last known positions first and gets the new ones in the background. Wait a minute or open another page.
- Check [practice access](14-practice-access.md). A switch opens a feature for everybody; access closes it for one level or student. Both must say yes.

## A switch that is meant to be turned off
`old_app_lobby` ("Old Android app in Online now") is on so that students with an old app and everybody else see each other. Turn it off once students have the new app. Too early, and students on the old app and the others no longer see each other in [Online now](12-live-duels-and-realtime.md). Too late does no harm while few students are online together.

## Adding a switch
1. Add it to `shared/featureFlags.js`, normally as `owner_only`.
2. Add the row in a migration.
3. Mark the part of the page with `data-feature="your_key"`, or check it in code.
4. Check it on the server too, if the feature saves something.

More in `docs/feature-flags.md`.

---
[All guides](../README.md)
