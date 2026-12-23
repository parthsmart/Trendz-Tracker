# Review entries

**Address:** `/pages/review.html` · **Who opens it:** teachers with permission, owners and directors

## What it is for
Check scores that students typed in themselves: approve them, ask about them or have them corrected.

## How it works
1. The list shows entries that are not yet verified, newest first, 50 on a page.
2. **Verify** says "I believe this". The score then earns its XP and is locked for the student. Up to 200 can be verified at once.
3. **Flag** asks the student to look again. The score stays open so they can fix it.
4. **Correct** changes the numbers and needs a reason. A teacher sends a correction request, and an owner or director decides.
5. History shows every step for one score: who, when, before, after, why.

## Why it works this way
- **Only typed scores need this.** Rounds done on the site are marked by the server and arrive already verified.
- **Every change goes through a database function** that also writes the history. Nobody can change a score without leaving a trace, and that includes owners.
- **Teachers request, owners decide,** so that two people see each changed score.

## The code
| File | Its job |
|---|---|
| `js/review.js` | The page |
| `js/recordSource.js` | Label: typed or done on the site |

## Data
| Name | What it does |
|---|---|
| `teacher_verify_scores`, `admin_set_verified` | Verify |
| `teacher_flag_score`, `admin_set_flag` | Flag |
| `teacher_request_score_correction`, `admin_decide_score_correction` | Request and decide |
| `result_audit` (table) | History |

## Good to know
- If a student says "I cannot edit my score", it is probably verified already.
- Verified paper scores earn XP but still never become records.

---
[All guides](../README.md)
