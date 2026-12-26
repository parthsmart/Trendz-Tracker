# Feature switches

**Address:** `/pages/feature-switches.html` · **Who opens it:** the owner (others are refused by the database)

## What it is for
Turn parts of the site on or off without a developer, for everybody or for people you pick.

## The four positions
| Position | Meaning |
|---|---|
| Everyone | On for all who may use it |
| Beta | On for the students and centres you pick, and for you with a "Beta" tag. Off for all others |
| Only me | Only the owner sees it, marked "Preview" |
| Off | Hidden for all, you too. Links to it disappear |

## Beta: pick who gets it
1. Tap **Beta**. Tick centres, or find students by name or ID.
2. Tap **Start beta**. The line under the switch says who is in it, and **Change** edits the list.
3. A picked **centre** means all its students and staff, also those who join later. A picked **student** also brings in the teachers and heads of their centre, because live classes and homework need them.
4. Directors belong to no centre, so they are not in a beta.
5. The list is kept when you move the switch to another position.

## Which features have a switch
| Group | Switches |
|---|---|
| Classes | Live classes, homework, weekly tests, resources |
| Results | Leaderboard, monthly report |
| Practice | Basics, Flash Anzan, Elements, Simple, Jr.MCWC, Memoriad, Calling rounds, National Competition and more |
| Others | Duels and play, rewards, social, journey, comfort, home blocks, fees |

Home, profile, account, notifications, announcements, attendance and the staff pages for students have none, because the site does not work without them.

## How it works
1. Switches are rows in the table `feature_flags`.
2. A change is saved at once, with an Undo and a record of who did it.
3. Other people's pages pick it up shortly after, when they next check.
4. Two places use the switch: the page hides the part, and for features that save something of their own (live classes, homework, tests, duels, store) the server refuses as well.

## Why it works this way
- **"Only me"** lets you try a feature on the real site with real data before any child sees it.
- **Off is safer than removing.** If something goes wrong on a Sunday evening, one tap stops it and no data is lost.

## The code
| File | Its job |
|---|---|
| `js/featureSwitches.js` | The page |
| `js/betaPicker.js` | The "Who tries this?" window |
| `shared/featureFlags.js` | The list of switches and starting positions |
| `js/featureFlags.js` | How every page reads them |
| `api/_featureFlags.js` | The check on the server |

## Data
| Name | What it does |
|---|---|
| `feature_flags`, `feature_flag_audit` (tables) | Positions and history |
| `feature_flag_set` | Change one (owner only) |
| `feature_beta` (table) | Who is picked for each beta |
| `feature_beta_set`, `feature_beta_list` | Save and read the picks (owner only) |

## Good to know
- These guides give the **starting** position in the code. The position right now is on this page.
- "Pause idle students" acts on people, not only on screens. Read its description before turning it on. It has no Beta: use the button for one student on the [Students](../teacher/students.md) page.
- Basics, Flash Anzan and Elements still open from a task or homework while they are off, so work a teacher has set can be done.
- More: [Feature switches](../basics/13-feature-switches.md) and `docs/feature-flags.md`.

---
[All guides](../README.md)
