# Basics targets

**Address:** `/pages/targets.html` · **Who opens it:** owners and directors

## What it is for
Say what "good" means for each Basics drill, for example at least 90% right in at most 2 minutes.

## How it works
1. Each category has a **default** target and may have one for a level.
2. When a score is shown, the database looks for the level's target first, then the default.
3. Students see "target met" beside the score.

## Why it works this way
- **Targets are compared when shown, not stored with the score.** If you change a target, old scores follow the new one at once.
- **A target for each level,** because what is easy for Level 5 is excellent for Level 1.

## The code
| File | Its job |
|---|---|
| `js/targets.js` | The page |

## Data
| Name | What it does |
|---|---|
| `basics_thresholds` (table) | The targets |
| `results_with_target` (view) | Scores with the right target beside them |

## Good to know
- Making a target harder can make last month's "met" become "not met". Tell students first.
- A category without a target simply shows no target.

---
[All guides](../README.md)
