# Feature switches

**Address:** `/pages/feature-switches.html` · **Who opens it:** the owner (others are refused by the database)

## What it is for
Turn parts of the site on or off without a developer.

## The three positions
| Position | Meaning |
|---|---|
| Everyone | On for all who may use it |
| Only me | Only the owner sees it, marked "Preview" |
| Off | Hidden for all, and the server refuses it |

## How it works
1. Switches are rows in the table `feature_flags`.
2. A change is saved at once, with an Undo and a record of who did it.
3. Other people's pages pick it up shortly after, when they next check.
4. Two places use the switch: the page hides the part, and the server refuses to save anything for it.

## Why it works this way
- **"Only me"** lets you try a feature on the real site with real data before any child sees it.
- **Off is safer than removing.** If something goes wrong on a Sunday evening, one tap stops it and no data is lost.

## The code
| File | Its job |
|---|---|
| `js/featureSwitches.js` | The page |
| `shared/featureFlags.js` | The list of switches and starting positions |
| `js/featureFlags.js` | How every page reads them |
| `api/_featureFlags.js` | The check on the server |

## Data
| Name | What it does |
|---|---|
| `feature_flags`, `feature_flag_audit` (tables) | Positions and history |
| `feature_flag_set` | Change one (owner only) |

## Good to know
- These guides give the **starting** position in the code. The position right now is on this page.
- "Pause idle students" acts on people, not only on screens. Read its description before turning it on.
- "Old Android app in Online now" stays on until students have the new Android app. Then turn it off. The reason is in [the basic guide](../basics/13-feature-switches.md).
- More: [Feature switches](../basics/13-feature-switches.md) and `docs/feature-flags.md`.

---
[All guides](../README.md)
