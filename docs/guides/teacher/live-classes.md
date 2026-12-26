# Live classes (staff)

**Address:** `/pages/live-classes.html` · **Who opens it:** owners and directors, and teachers for their classes

## What it is for
Plan, start and look back at online classes.

## The kinds of class
| Kind | What it is |
|---|---|
| Live room | A Webinar.gg room inside our site |
| Zoom | Your own Zoom link, up to 40 minutes |
| Recorded | A video shown at a set time |

## How it works
1. Choose the kind, time, teacher and students.
2. For a live room, the server creates the room at the provider.
3. It checks that no other room class is at the same time, because the plan allows only a set number together.
4. Start opens the room for the teacher. Students get the Join button 15 minutes before.
5. The server asks the provider if the class is running or over, and the list follows.

## Why it works this way
- **Teachers need a permission to plan classes** (off at first), because all rooms share one paid account.
- **40 minutes for Zoom** is the limit of Zoom's free plan. Better to stop you here than in the middle of a lesson.
- **Recordings are for owners and directors only,** because children's voices and names are in them.

## The code
| File | Its job |
|---|---|
| `js/liveClasses.js` | The page |
| `api/live-class.js`, `api/_liveClass.js` | Rooms, joining, status |
| `api/_teacherWebinarEmail.js` | Finds the teacher's real email, needed to invite them as co-host |

## Data
| Name | What it does |
|---|---|
| `live_classes` (table) | The plan |
| `live_class_recordings` (table) | Recordings |

## Good to know
- The switch `live_classes` in [Feature switches](../owner/feature-switches.md) closes this page, the students' pages and joining. A class already under way is not ended, but nobody new can join. In a beta, staff of a picked student's centre can use this page too.
- This page checks your role with its own code, not the usual guard, so a change to the guard must be checked here too.
- What students see: [My live classes](../student/my-live-classes.md).

---
[All guides](../README.md)
