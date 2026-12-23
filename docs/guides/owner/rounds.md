# Student rounds

**Address:** `/pages/rounds.html` · **Who opens it:** owners and directors

## What it is for
Look at and repair one student's Jr.MCWC rounds, and look after online papers.

## How it works
1. Choose a student and, if you like, a series.
2. The table shows round number, date, type, time and how many scores it has.
3. You can add a round or change its date, type or time.
4. A round can be deleted only while it has no scores.
5. The second part lists online papers and their state.

## Why it works this way
- **Rounds belong to a student,** not to the class. Each child has their own round 1, 2, 3, because children start at different times.
- **A round with scores cannot be deleted,** so a wrong click cannot remove a child's work.

## The code
| File | Its job |
|---|---|
| `js/rounds.js` | The page |
| `js/jmcwcClient.js` | Online papers |

## Data
| Name | What it does |
|---|---|
| `student_rounds`, `results` (tables) | Rounds and scores |

## Good to know
- To add many old rounds, use [Import](import.md), not this page.
- An old table called `rounds` still exists in the database but is no longer used.

---
[All guides](../README.md)
