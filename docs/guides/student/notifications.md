# Notifications

**Address:** `/pages/notifications.html` · **Who opens it:** students, owners and directors

## What it is for
Everything that needs the student's attention in one list: tests coming, announcements, private notes from staff, and duels waiting for a move.

## How it works
1. The database function `my_notifications` builds the list when asked, from tests, announcements and messages.
2. Waiting duels are added from `my_duels`.
3. The bell on every page uses the same list and remembers it for 60 seconds.
4. Dismiss hides an item at once and shows Undo for 5 seconds. Only after that is it saved.

## Why it works this way
- **Most items are worked out, not stored.** If a teacher changes a test date, the notice is right straight away. There are no old copies to fix.
- **The 60-second memory** saves a request on every single page.
- **Undo before saving** is kinder than asking "are you sure?" each time.

## The code
| File | Its job |
|---|---|
| `js/notifications.js`, `js/notificationsView.js` | The page |
| `js/notificationBadge.js` | The bell |
| `js/studentMessages.js` | Private notes |

## Data
| Name | What it does |
|---|---|
| `my_notifications`, `dismiss_notification` | List and hide |
| `student_messages` (table) | Notes from staff |

## Good to know
- Test reminders are left out while the switch `weekly_tests` is off for the student.
- These are inside the website only. The site does not send push messages to the phone.
- A student can read and dismiss a note, but cannot change or answer it.

---
[All guides](../README.md)
