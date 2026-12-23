# How to read and change the code

## The folders
| Folder | What is in it |
|---|---|
| `pages/` and the HTML files at the top | One file for each page |
| `js/` | What the pages do |
| `css/` | How they look |
| `shared/` | Rules used by page and server |
| `api/` | Server programs |
| `supabase/migrations/` | The database, step by step |
| `supabase/rollbacks/` | How to take a step back |
| `tests/` | Automatic checks |
| `docs/` | Explanations and decisions |
| `public/` | Pictures, icons, fonts |

## Finding things
- **"Where does this text come from?"** Search the whole project for the words.
- **"What does this page load?"** See the last part of [What happens when a page opens](02-what-happens-when-a-page-opens.md).
- **"What does this database function do?"** Search `supabase/migrations/` for its name and read the **highest** number. Later files replace earlier ones. A few older functions, such as the import and test-removal ones, were made directly in the live database and have no file here. Look at those in Supabase.
- **"Why was it done this way?"** Look in `docs/DECISIONS.md`, then `docs/HANDOVER.md`.

## A pattern you will see often
Many features have two files, for example `leaderboard.js` and `leaderboardView.js`. The first talks to the database and handles clicks. The "View" file only turns data into HTML. That part can be tested without a browser.

## Common changes
| You want to | Change |
|---|---|
| A word on a page | The HTML file, or the `js` file that writes it |
| A menu item | `js/navConfig.js`, and `js/appRail.js` for the side menu |
| A colour used everywhere | `css/variables.css` |
| Points for a class or test | [Competition settings](../owner/competition.md), no code needed |
| Who can open a page | `requireAuth([...])` in its script **and** the database rules |
| A new page | HTML, script, menu, `shared/sitePages.js`, and a guide here |

## Rules that must not be broken
They are in `docs/CONSTRAINTS.md`. In short: no new packages without the owner's yes, no secret key in the browser, rules on every table, scores marked on the server, little data about children, nothing really deleted.

## Escaping text
You will see `escapeHtml(...)` everywhere. Names and messages come from people. Without it, someone could put code into a name and it would run on other people's screens. Never remove it.

## Keep the guides true
A change is finished only when its guides are finished. In the **same pull request**, update:
1. the guide of every page that changed,
2. any basic guide that explains the rule that changed,
3. the index in `docs/guides/README.md`, if a guide was added or removed.

`tests/guides.test.js` fails if a page has no guide, if a link between guides is broken, or if a guide names a file that no longer exists. It cannot tell whether the words are still true, so read the guide again after each change.

---
[All guides](../README.md)
