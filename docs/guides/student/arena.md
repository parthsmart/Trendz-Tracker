# Arena

**Address:** `/pages/arena.html` · **Who opens it:** students and all staff

## What it is for
Weekly competition between groups: leagues, and class against class.

## What you see
Students see two tabs: League and Class vs class. Staff also get a Rewards tab, where heads and owners manage prizes, and teachers and owners get a link to the students' duels.

## How it works
**Leagues**
1. Each week, students who practise are put in groups of up to 20. There are five leagues, from Sprout to Galaxy.
2. XP earned that week decides the order.
3. When the week ends, about a quarter of the group (between 1 and 5) moves up. In groups of 8 or more, about a quarter moves down. A student with no XP that week also moves down.

**Class against class**
Levels are compared by **average** weekly XP for each student, not by total.

## Why it works this way
- **Small groups** give everybody someone to catch. In one table of 300, most children would have no hope.
- **Average, not total,** so a big class does not win only by being big.
- **The week closes when someone looks.** There is no midnight job. The first visit in a new week makes the database finish the old one, exactly once. It is one less thing that can fail in the night.
- **No links to Duels or the Store for students.** Both have their own button in the menu, so the Arena does not repeat them. An old link to the Duels or Rewards tab opens the right page.
- **The "moving down" mark** is shown only to the student and staff, so nobody is teased.

## The code
| File | Its job |
|---|---|
| `js/arena.js`, `js/arenaView.js` | The page |
| `js/arenaHome.js` | The small league card on the home page |

## Data
| Name | What it does |
|---|---|
| `league_board` | Your group and last week's result |
| `class_vs_class` | Averages for each level |

## Good to know
- If the Store is switched off, students see the Rewards tab here instead.
- Switch: `leagues` (default in the code: everyone).
- League, tier and level are three different things. See [XP, tiers, coins and badges](../basics/10-xp-tiers-coins-badges.md).
- Groups are made inside one centre.

---
[All guides](../README.md)
