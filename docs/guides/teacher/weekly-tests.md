# Weekly tests (staff)

**Address:** `/pages/weekly-tests.html` · **Who opens it:** teachers with permission, owners and directors

## What it is for
Make the weekly test, enter marks for paper tests, and see results.

## How it works
1. Choose **offline** (paper, you type the marks) or **online** (done on the site).
2. Add sections: up to 12, each with a kind and time. Online tests also have an opening and closing time.
3. Everything is saved in one step.
4. Online results arrive by themselves. For offline tests you type correct and total for each student and section.
5. After closing, the leaderboard tab shows the ranking.

## Why it works this way
- **A section with scores is locked.** Changing the question type after students have answered would make the marks meaningless.
- **Reset gives one student a new try** at one section, for example after a power cut. It is a clear action by staff, not something students can do.
- **Removing a test can be undone for 30 days.**
- **Reuse** copies an old test as a new one, because most tests have the same shape.

## The code
| File | Its job |
|---|---|
| `js/weeklyTests.js`, `js/weeklySections.js` | The page and section builder |
| `js/weeklyTestReuse.js` | Copy an old test |
| `js/weeklyTestBoard.js` | Results and ranking |

## Data
| Name | What it does |
|---|---|
| `save_weekly_test_sections_atomic` | Saves test and sections together |
| `weekly_tests`, `weekly_test_sections`, `weekly_test_scores` (tables) | The test and marks |
| `admin_remove_weekly_test`, `admin_restore_weekly_test` | Remove and undo |

## Good to know
- Jr.MCWC sections can only be used in offline tests.
- Times are India time. A test without a time is open all that day.
- What students see: [Weekly Test](../student/weekly-test.md).

---
[All guides](../README.md)
