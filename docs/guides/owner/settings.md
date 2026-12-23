# Settings

**Address:** `/pages/settings.html` · **Who opens it:** owners and directors

## What it is for
A front door to pages you need only now and then: tasks, targets, categories, competition, import, backup, teachers and more.

## How it works
It is a list of cards in groups with a search box. The list is written in one file, and the search looks at names and descriptions in the browser. The page stores nothing itself.

## Why it works this way
Putting a dozen or more rarely used pages in the main menu would hide the five used every day.

## The code
| File | Its job |
|---|---|
| `js/settings.js` | Draws the cards |
| `js/settingsHub.js` | The list of cards and the search |

## Good to know
- To add a settings page, add its card in `js/settingsHub.js`.
- Seeing a card does not give the right to use it. Each page checks for itself.
- [Network](network.md), [Feature switches](feature-switches.md) and [Fee payments](fee-payments.md) are in the side menu instead, under Manage.

---
[All guides](../README.md)
