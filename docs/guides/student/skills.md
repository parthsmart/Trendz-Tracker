# Fix my weak spots

**Address:** `/pages/skills.html` · **Who opens it:** students, and staff to look, when the switch is on

## What it is for
Most people practise what they already do well. This page picks what you get wrong and gives a short daily drill of just that.

## How it works
1. Each question you answer in practice is given a **skill name**, such as "7 × 8" or "2-digit addition with a carry".
2. For each skill the page looks at how often you are right and how long you take.
3. The drill chooses up to four skills that are weak or due for review, for about three minutes.
4. Each skill sits in a box. Answer well and it moves up a box; answer badly and it goes back.

| Box | Comes back after |
|---|---|
| 1 | the same day |
| 2 | 1 day |
| 3 | 3 days |
| 4 | 7 days |
| 5 | 14 days |

This method is called Leitner boxes, or spaced repetition: you review something just before you would forget it.

## Why it works this way
- **Small skills, not whole categories.** "You are weak in multiplication" does not help. "You are slow at 7 × 8" does.
- **A few answers are needed before a skill is judged,** so one slip does not label a child.
- **Both accuracy and speed matter.** A skill is strong only when it is right (90%) and inside its goal time.

## The code
| File | Its job |
|---|---|
| `shared/skills.js` | Names the skills, sets goals and boxes |
| `js/skillsPage.js` | The drill |
| `js/skillsView.js` | Shows strengths and weak spots |
| `js/skillData.js` | Loads and saves |

## Data
| Name | What it does |
|---|---|
| `skill_log` | Saves answers with their skill |
| `skill_stats` | Reads the summary |
| `skill_drill_finish` | Finishes a drill and moves the boxes |

## Good to know
- Switches: `weak_spot_drills` for this page, `skill_heatmap` and `exam_readiness` for the panels elsewhere (default in the code: only the owner).
- Staff can look, but only students' answers are saved.

---
[All guides](../README.md)
