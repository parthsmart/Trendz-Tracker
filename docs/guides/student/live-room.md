# Live class room

**Address:** `/pages/live-room.html` · **Who opens it:** any signed-in person invited to that class

## What it is for
The class itself, inside our site, with nothing else on the screen.

## How it works
1. The link holds the class number. If you are not signed in, you go to sign in and then come back here.
2. The page asks `/api/live-class` to join. The server checks that you are invited and that it is time.
3. The server asks the meeting provider (Webinar.gg) for a personal entry token and passes it to the page.
4. The room opens in a frame inside the page.

## Why it works this way
- **The key to the meeting service stays on the server.** The browser gets only a one-person pass.
- **The pass is kept in memory only.** It is not saved on the device, so a shared computer keeps nothing.
- **The offline helper ignores this page,** so that a half-loaded room is never shown.

## The code
| File | Its job |
|---|---|
| `js/liveRoom.js` | Joins and shows the room |
| `api/_liveClass.js` | Checks and gets the pass |

## Good to know
- When the switch `live_classes` is off for a person ([Feature switches](../owner/feature-switches.md)), the server refuses to let them join, also from an old link.
- The browser will ask to use the microphone and camera. If the person said no, it must be changed in the browser's own settings.
- Zoom classes do not use this room.
- If the room is empty or shows an error, check whether the provider is working before looking at our code.

---
[All guides](../README.md)
