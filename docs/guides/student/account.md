# Account

**Address:** `/pages/account.html` · **Who opens it:** everyone who is signed in

## What it is for
Who am I, what may I do here, and how should the site feel on my device?

## How it works
1. It shows your name, ID, role, level and join date, for reading only.
2. Students see which practice their teacher has opened. Staff see their permissions.
3. Settings: sound, volume, vibration, motion, large numbers and more. A change works at once, is saved on the device, and a moment later in the database, so it follows you to another device.
4. Students get one button, to their profile and badges. Other pages are not repeated here, because the menu has them.
5. Install the app and sign out are here too.

## Why it works this way
- **Saved twice.** The device copy makes the page look right before it is drawn. The database copy moves with you. When the two differ, the newer one wins.
- **No personal form.** Children cannot type personal details here, so nothing extra is collected.

## The code
| File | Its job |
|---|---|
| `js/account.js` | The page |
| `js/prefs.js`, `shared/studentPrefs.js` | Settings and allowed values |
| `js/motion.js`, `js/feedback.js` | Movement, sound and vibration |

## Data
| Name | What it does |
|---|---|
| `my_preferences`, `save_my_preferences` | Your settings only |

## Good to know
- To change a name or level, ask staff. They do it on [Student details](../teacher/student-detail.md).
- Sounds are explained in `docs/SOUNDS.md`.

---
[All guides](../README.md)
