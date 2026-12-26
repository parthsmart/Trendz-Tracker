# Basics (log and history)

**Address:** `/pages/basics.html` · **Who opens it:** students and all staff, for their own scores

## What it is for
Basics are short speed drills of one kind of sum, for example 1 digit with 4 rows (`1d4r`). This page has two jobs: write down a score done on paper, and look back at old scores. To practise on screen it sends you to [Practise Basics online](basics-practice.md).

## How it works
1. It loads the list of Basics categories and hides the ones you may not use.
2. To log a paper score you pick the category and type correct, total and time.
3. The database, not the page, sets the date for "today". You may pick an earlier day, but only up to 7 days back.
4. History shows 20 entries at a time. Each score has a colour and words, such as "3 wrong", next to it.

## Why it works this way
- **Typed scores and site scores are kept apart.** A paper score is only a claim, so it is marked "logged offline". It appears in history, but it can never become a record or a personal best. Rounds done on the site carry proof.
- **The date comes from the database** because a phone's clock can be wrong or changed.
- **The 7-day limit** lets a child catch up after a weekend but stops old weeks from being filled in later.

## The code
| File | Its job |
|---|---|
| `js/basics.js` | Form and history |
| `js/basicsSupport.js` | Shared rules and labels |
| `js/historyFilters.js` | Filters |
| `js/scoreColors.js`, `shared/scoreColors.js` | Score colours |

## Data
| Name | What it does |
|---|---|
| `results` (table) | Every score, typed or from the site |
| `results_with_target` (view) | Scores with the target beside them |
| `categories`, `basics_thresholds` (tables) | List of drills and the targets for each level |

## Good to know
- The switch `basics` in [Feature switches](../owner/feature-switches.md) hides this page. Links from a task, homework or a student's record still open it, so set work can be done.
- Once a teacher has verified or corrected a score, it is locked and the student cannot change it.
- Colours: green is all correct, orange is 1 to 10 wrong, cyan is more than 10 wrong. The words are there so that nobody has to rely on colour.

---
[All guides](../README.md)
