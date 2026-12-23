# Import old score sheets

**Address:** `/pages/import.html` · **Who opens it:** owners and directors

## What it is for
Bring years of scores from a spreadsheet into the site, one student at a time.

## How it works
1. Save the sheet as CSV and choose the student.
2. The browser reads the file. Nothing is sent yet.
3. You see a preview: rounds, dates and category names. Problems are marked, and you can correct cells there.
4. If a name in the sheet is unknown, you say which category it is. The site remembers it for next time.
5. Import sends the rounds in small groups.
6. Each import is a **batch** with a history, and a whole batch can be undone.

## Why it works this way
- **Preview first,** because old sheets are full of surprises: merged cells, odd dates, missing totals.
- **Existing scores are never overwritten.** The import only adds.
- **Undo by batch** makes a mistake cheap.
- **Text from the file is only ever shown as text,** so nothing hidden in a sheet can run.

## The code
| File | Its job |
|---|---|
| `js/import.js` | The page |
| `js/importParser.js` | Reads the CSV |
| `js/importResolver.js`, `js/importPlan.js` | Match names, plan the work |

## Data
| Name | What it does |
|---|---|
| `admin_start_import`, `admin_import_rounds`, `admin_finish_import` | The steps |
| `admin_undo_import` | Undo |
| `import_batches`, `category_aliases` (tables) | History, remembered names |

## Good to know
- The file can be up to 2 MB.
- Imported scores are "offline" scores. They show in history but do not become records.
- Try one student first and look at their score sheet before you do the rest.

---
[All guides](../README.md)
