# Elements (choose a drill)

**Address:** `/pages/elements.html` · **Who opens it:** students and all staff

## What it is for
Elements are the small building blocks behind big sums: squares, day codes and month codes for calendar sums, and others. This page lists the drills and shows how you have done in each.

## How it works
1. The list of drills comes from one file, `js/drillCatalog.js`, in groups.
2. Your practice access removes the ones you may not use.
3. Your past results are read from `activity_results` and shown beside each drill.
4. Choosing one opens the [drill worksheet](element-drill.md).

## Why it works this way
The drill list is in code, not in the database, because each drill needs its own question maker on the server. A drill added only as a database row would have no questions.

## The code
| File | Its job |
|---|---|
| `js/elements.js` | The page |
| `js/drillCatalog.js` | Names, groups and settings of all drills |
| `js/elementsCard.js`, `js/drillStats.js` | Past results |

## Good to know
- The switch `elements` in [Feature switches](../owner/feature-switches.md) hides this page. Links from a task, homework or a student's record still open it, so set work can be done.
- To add a drill, change `js/drillCatalog.js` **and** the maker in `api/_drills.js`. Tests compare the two.
- Some older comments in the code mention fewer drills than there are now. Trust the catalogue file.

---
[All guides](../README.md)
