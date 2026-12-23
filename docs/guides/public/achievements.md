# Achievements page

**Address:** `/achievements.html` · **Who opens it:** everyone

## What it is for
Proof. It shows medals, records, photos and the story of the institute year by year, for parents and sponsors who want evidence before they enquire.

## How it works
1. The page is plain HTML. Every milestone is written in the file by hand; there is no database behind it.
2. `js/site-pages.js` animates the journey: as you scroll, a line fills down the timeline and each year lights up. It also counts the big numbers up when they come into view.
3. `js/pages.js` opens a photo at full size when you tap it, and lets you move to the next one.
4. The top bar and menu come from `js/notebookShell.js`, the same as on the other public pages.

## Why it works this way
- Medals change a few times a year. A hand-written page is simpler, faster and safer than an admin screen for something edited that rarely.
- The timeline checks the device setting "reduce motion". Someone who gets dizzy from moving pages sees everything still and complete.

## The code
| File | Its job |
|---|---|
| `achievements.html` | All text, years and photo links |
| `css/notebook.css`, `css/pages.css` | Look of the page |
| `js/site-pages.js` | Timeline and counting numbers |
| `js/pages.js` | Photo viewer |

## Good to know
- To add a year, copy one milestone item in the HTML, then change its year, text and photos. The animation picks it up by itself.
- Photos live under `public/site/img` and `public/landing/img`, usually in a small and a large size so phones do not download the large one.
- These achievements have nothing to do with the badges students earn inside the app. Those are explained in [XP, tiers, coins and badges](../basics/10-xp-tiers-coins-badges.md).

---
[All guides](../README.md)
