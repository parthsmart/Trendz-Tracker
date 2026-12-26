# Resources and lectures

**Address:** `/pages/resources.html` · **Who opens it:** staff to manage, students to read and watch

## What it is for
The library: links, PDFs, guides and recorded video lessons.

## How it works
1. Students see what is meant for them. Staff see the same page with add and edit buttons.
2. A material has a title, a topic and a web link. The file itself stays where it is, for example in Google Drive.
3. Lectures are grouped by category and play in order inside the page. Their list comes from `/api/lectures`.

## Why it works this way
- **Links, not uploads.** Files cost storage, and videos cost far more. Drive already does this well.
- **Only `http` and `https` links are accepted,** both by the page and by the database. Other kinds of link can run code.
- **Lectures go through the server** because it checks who may watch before it gives out the video address.

## The code
| File | Its job |
|---|---|
| `js/resources.js` | The page |
| `js/mediaPlayer.js` | The video player |
| `api/_lectures.js` | The lecture list |

## Data
| Name | What it does |
|---|---|
| `resources`, `resource_recipients` (tables) | Materials and who sees them |
| `lectures`, `lecture_categories` (tables) | Videos |
| `save_resource_atomic` | Saves both parts together |

## Good to know
- The switch `resources` in [Feature switches](../owner/feature-switches.md) closes this page for students and staff. Files are kept.
- If a student sees "access denied" on a file, change the sharing setting in Google Drive. Our site cannot change it.
- `/api/lectures` is not a file of its own. `vercel.json` points it to the live-class file. The reason is in [How the site fits together](../basics/01-how-the-site-fits-together.md).

---
[All guides](../README.md)
