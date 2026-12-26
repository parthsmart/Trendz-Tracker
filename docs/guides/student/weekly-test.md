# Weekly Test

**Address:** `/pages/weekly-test.html` · **Who opens it:** students

## What it is for
The regular test set by the teacher. It shows tests that are open now, coming up and past, and has a leaderboard tab.

## How it works
1. `my_weekly_tests` returns only the tests meant for you: your level, your centre, or you by name.
2. An online test has sections. Pressing Start on a section **uses your one official try**. The page warns you first.
3. The section opens the normal practice page for its kind, in test mode. The server makes the questions, marks them and saves the result with the test.
4. An offline test is done on paper. The teacher types in the scores.
5. After an online test closes you may practise it as often as you like. The page shows where you would have stood.

**Points for a section = correct answers minus wrong answers, never below 0.**

## Why it works this way
- **Wrong answers cost a point,** so wild guessing does not pay.
- **One try is reserved in the database** the moment you start. Pressing twice, or using two phones, still gives one try.
- **The board opens after closing,** so early finishers do not help or worry the others.
- **Practice runs are stored in separate tables,** so they can never change an official result.

## The code
| File | Its job |
|---|---|
| `js/weeklyTest.js` | The page |
| `js/weeklyTestView.js`, `js/weeklyTestRunner.js` | Status texts and test mode |
| `js/weeklyTestPracticeView.js` | Practice after closing |
| `api/weekly-test.js`, `api/_weeklyTest.js` | Start, mark, save |

## Data
| Name | What it does |
|---|---|
| `weekly_tests`, `weekly_test_sections` | The test and its parts |
| `weekly_test_attempts`, `weekly_test_scores` | Tries and results |
| `weekly_test_practice_standing` | Where a practice run would have stood |

## Good to know
- When the switch `weekly_tests` is off ([Feature switches](../owner/feature-switches.md)), this page and its reminders are hidden and no section can be started. A section already open can still be handed in. Staff keep their page.
- Test times are in India time.
- Test results do not count towards daily to-dos.
- If the internet really failed during a section, a teacher can reset that try on their [Weekly tests](../teacher/weekly-tests.md) page.

---
[All guides](../README.md)
