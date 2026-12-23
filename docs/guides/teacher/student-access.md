# Practice access

**Address:** `/pages/student-access.html` · **Who opens it:** teachers, owners and directors

## What it is for
Choose which practice each level may use, so a beginner is not lost among 24 drills.

## How it works
1. Pick a level and tick what is open: Basics categories, Elements drills, Flash modes, Memoriad events, Calling Rounds, Simple and Jr.MCWC.
2. **Owners and directors** save a default for the level.
3. **Teachers** apply the choice to their own students in that level.
4. For one student, set an exception on [Student details](student-detail.md).

The most specific rule wins: **student, then level, then everything open.**

## Why it works this way
- **No rule means everything is open.** If something is forgotten, a child can practise too much, not nothing.
- **The server checks again** when a round starts. Hiding the tile is only the polite part.

## The code
| File | Its job |
|---|---|
| `js/studentAccessPage.js` | The page |
| `js/studentAccess.js` | The rules, used by all practice pages |

## Data
| Name | What it does |
|---|---|
| `get_student_effective_access` | The final answer for one student |
| `admin_save_level_access` | Level default |
| `teacher_bulk_apply_level_access` | Apply to my students |
| `save_student_access_override`, `reset_student_access_override` | One student |

## Good to know
- If a student says a mode has disappeared, look here first, then at the [feature switches](../owner/feature-switches.md).
- After adding a new category, check levels with a hand-picked list. They do not get it by themselves.

---
[All guides](../README.md)
