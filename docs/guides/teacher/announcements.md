# Announcements

**Address:** `/pages/announcements.html` · **Who opens it:** teachers with permission, owners and directors

## What it is for
Tell students something: a holiday, a test, a workshop.

## How it works
1. Write a title (up to 80 characters) and a message (up to 500), and pick everyone, a level or named students.
2. Choose when it shows and when it hides. A preview shows what students will see.
3. It appears in the students' [Notifications](../student/notifications.md) in that period.
4. A side panel lists the tests of the next 14 days, with a ready message for WhatsApp.

## Why it works this way
- **Start and end times** mean old notices leave by themselves.
- **The message is plain text.** No code or formatting can be hidden in it, which keeps every student's page safe.
- **"Everyone" means your centre** when a teacher or head sends it. Only owners and directors can reach all centres.

## The code
| File | Its job |
|---|---|
| `js/announcements.js` | The page |
| `js/reportMessage.js` | The WhatsApp text |

## Data
| Name | What it does |
|---|---|
| `announcements` (table) | The notices |
| `save_announcement_atomic` | Saves notice and receivers together |

## Good to know
- Students see it the next time they open the site. It does not ring their phone. For something urgent, use WhatsApp.
- Parents do not have accounts, so they do not see announcements.

---
[All guides](../README.md)
