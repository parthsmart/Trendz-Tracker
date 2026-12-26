# My live classes

**Address:** `/pages/my-live-classes.html` · **Who opens it:** students

## What it is for
A list of online classes for this student with a Join button that works at the right time.

## How it works
1. `get_eligible_live_classes_for_student` returns only classes for your level or for you by name, in your centre.
2. The list refreshes every 30 seconds, so a class that starts shows up by itself.
3. Join opens 15 minutes before the start.
4. Pressing Join opens the [live room](live-room.md), or Zoom for a Zoom class.
5. "Add to calendar" gives a small file that any calendar app can read.

## Why it works this way
The meeting link is not in the list. The server gives it only when you press Join and only if you are invited. So links cannot be passed around in advance.

## The code
| File | Its job |
|---|---|
| `js/studentLiveClasses.js`, `js/studentLiveClassesView.js` | The page |
| `api/live-class.js`, `api/_liveClass.js` | Join and status |

## Good to know
- The owner can turn live classes off, or on for picked students and centres only: switch `live_classes` in [Feature switches](../owner/feature-switches.md). When it is off, the page says "coming soon" and its links and home card are gone.
- If a class is missing, check its audience on the teacher's [Live classes](../teacher/live-classes.md) page first.
- All times are India time.

---
[All guides](../README.md)
