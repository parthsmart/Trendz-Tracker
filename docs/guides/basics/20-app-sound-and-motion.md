# Installing the app, sound and motion

## The website as an app
The site is a **PWA**, a website that can be installed. After "Install app" it has an icon and opens without the browser's bars. It is still the same website, so there is nothing to update.

## Does it work without internet?
No, and that is a choice. Practice is marked on the server, so it needs a connection. A small helper (`public/sw.js`) only looks after opening pages. It never touches scores, sign in or live classes, because old data there would be worse than none.

Two pages do protect work when the connection drops: online Jr.MCWC papers keep unsent answers on the device, and an Elements worksheet can be sent again.

## Sound
Sounds are made or played only after the first tap, because browsers do not allow a page to make noise by itself. If there is no sound, tap once and check the phone's silent switch. During tests, music stays off unless the student allows it.

## Motion
There are three settings: Full, Light and Off. If the device asks for less motion, the site follows. Some people feel ill from moving screens, and cheap phones become slow.

## Settings that travel with you
They are saved on the device and in the database. On a new phone you get the same settings after signing in. If the two differ, the newer one wins.

## Where in the code
`public/manifest.webmanifest`, `public/sw.js`, `js/pwaInstall.js`, `js/feedback.js`, `js/motion.js`, `js/prefs.js`, `docs/SOUNDS.md`

---
[All guides](../README.md)
