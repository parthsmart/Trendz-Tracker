# Categories

**Address:** `/pages/categories.html` · **Who opens it:** owners and directors

## What it is for
The list of all kinds of sums: the Jr.MCWC categories, Basics drills and others, and their order.

## How it works
1. Categories are shown by section. You can add, rename, reorder or switch them off.
2. Jr.MCWC categories also belong to a **series**, for example the old or new simulator. Each series has its own order.
3. A new Jr.MCWC category joins the current series at the end.

## Why it works this way
- **There is no delete button.** Old scores point to a category. Deleting it would leave scores with no name.
- **Series exist** because the exam changed its categories over the years, and old score sheets must still read correctly.

## The code
| File | Its job |
|---|---|
| `js/categories.js` | The page |

## Data
| Name | What it does |
|---|---|
| `categories` (table) | The list |
| `round_series`, `category_series` (tables) | Series and order |

## Good to know
- A new Basics category can be logged at once, but it can be practised **online** only if the question maker understands its name (`api/_drills.js`). For example, `1d4r` means 1 digit, 4 rows.
- After adding one, set its [target](targets.md) and check [practice access](../teacher/student-access.md).

---
[All guides](../README.md)
