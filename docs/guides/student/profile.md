# My profile

**Address:** `/pages/profile.html` · **Who opens it:** students; teachers and owners can open it too

## What it is for
The child's own corner: photo or avatar, motto, tier, badges, cards and wins.

## How it works
1. One database function, `my_profile`, returns the whole page.
2. A new photo is made small in the browser (256 pixels) before it is sent. It is stored in a private folder.
3. To show a photo, the site asks for a link that stops working after an hour.
4. The motto can be up to 60 characters.
5. Chests can be opened here, and badges are shown with the ones still to earn.

## Why it works this way
- **Private photos with short links.** A copied photo address stops working soon, so children's photos cannot be collected.
- **Shrinking on the device** saves mobile data and removes hidden details, such as the place where the photo was taken.
- **Badges are given by the database** when something really happens. The page has no "give badge" button that someone could press.

## The code
| File | Its job |
|---|---|
| `js/profile.js`, `js/profileView.js` | The page |
| `js/profileExtras.js`, `js/profileWins.js` | Cards, chests, wins to share |
| `js/avatars.js` | Photos and avatars |

## Data
| Name | What it does |
|---|---|
| `my_profile`, `set_my_profile` | Read, and save motto and favourite |
| `set_my_avatar`, `clear_avatar` | Photo |
| `student_badges`, `badge_catalogue` (tables) | Earned and possible badges |

## Good to know
- Name, level and login ID can only be changed by staff.
- Staff can remove a photo that is not suitable.

---
[All guides](../README.md)
