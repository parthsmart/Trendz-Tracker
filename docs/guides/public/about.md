# About page

**Address:** `/about.html` · **Who opens it:** everyone

## What it is for
It tells visitors who is behind Trendz Abacus, what is taught and how, so that the institute feels like real people and not only a website.

## How it works
It is the simplest kind of page: text and photos in one HTML file. `js/pages.js` adds the photo viewer, `js/site-pages.js` adds small effects and the enquiry button, and `js/notebookShell.js` draws the top bar. Nothing is read from or written to the database.

## Why it works this way
Text that seldom changes should live in the page itself. It loads quickly, search engines read it easily, and it still works if the database is down.

## The code
| File | Its job |
|---|---|
| `about.html` | The content |
| `css/notebook.css`, `css/pages.css` | Shared public look |
| `js/pages.js`, `js/site-pages.js`, `js/notebookShell.js` | Photos, effects, top bar |

## Good to know
- To change the text, edit `about.html` and release. There is no admin screen for it.
- The four public pages share one stylesheet, so a change in `css/notebook.css` shows on all of them. Look at all four after touching it.

---
[All guides](../README.md)
