# Elements drill worksheet

**Address:** `/pages/element-drill.html` · **Who opens it:** students and all staff

## What it is for
A full worksheet on one screen against the clock. All questions are visible, as on paper, and you fill in the boxes.

## How it works
1. The page asks `/api/drill` to start the drill named in the link. The server makes the questions and keeps the answers.
2. You move between boxes with Enter or Tab. The page counts the time down.
3. When you finish, or the time ends, the page sends every box at once.
4. The server marks the filled boxes, saves the result and returns which were right.
5. If the internet drops at that moment, the page keeps your answers and offers to send them again.

## Why it works this way
- **The timer measures real time passed,** it does not count ticks. Counting ticks would run slow on a busy phone.
- **The server allows a short extra time** after the limit, so a slow connection does not cost a child the round.
- **Empty boxes are not attempts.** The score shows accuracy on what you tried.

## The code
| File | Its job |
|---|---|
| `js/elementDrill.js` | The worksheet |
| `js/calendarKeys.js` | Help for calendar codes |
| `api/drill.js`, `api/_drills.js` | Start, mark, save |

## Data
| Name | What it does |
|---|---|
| `drill_sessions` | The open worksheet and its answers |
| `activity_results` | The saved result |

## Good to know
- The switch `elements` in [Feature switches](../owner/feature-switches.md) hides this page too, except from a task or homework.
- If every box is empty, nothing is saved.
- Homework, to-do tasks and weekly tests open this same page with extra details in the link.

---
[All guides](../README.md)
