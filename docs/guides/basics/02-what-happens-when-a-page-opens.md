# What happens when a page opens

Every page inside the app starts the same way. Learn it once and you know the start of about 60 pages.

## Step by step
1. **HTML arrives.** The browser shows the empty frame of the page.
2. **`theme-boot.js` runs first.** It applies large numbers and reduced motion before anything is drawn, so nothing jumps.
3. **The page's own script starts,** for example `js/flash.js` for the Flash page.
4. **It calls `requireAuth([...])`** in `js/guard.js` with the list of roles that may open the page.
5. **The guard checks:**
   - Is anyone signed in? If not, go to sign in.
   - Is the account active, and its centre too?
   - Is the role on the list? If not, go to that person's own home.
   - Is the feature switched on? If not, show "Coming soon".
6. **The menu is drawn** for that role from `js/navConfig.js`.
7. **The page loads its data and draws it.** Student home asks for nearly everything in one question; see [Speed](23-speed-and-caching.md).

## Is the guard the real lock?
No. It is a helpful doorman. It sends people to the right place, but it runs in the visitor's own browser, and anything there can be changed.

**The real lock is in the database.** Even if someone got past the guard, the page would be empty, because the database gives no rows to the wrong person. See [How the database keeps data private](05-how-the-database-keeps-data-private.md).

## Why does the menu sometimes appear before the data?
Your name and role are kept in the tab for a short time, so the menu can be drawn at once while the data is still coming. A page that shows something quickly feels faster, even if the total time is equal.

## Reading any page yourself
1. Open the HTML file and look at the bottom for the `<script>` line.
2. Open that JavaScript file and read the comment at the top.
3. Search for `requireAuth`. The page's work begins there.
4. Search for `.rpc(` (database functions), `.from(` (tables) and `/api/` (server programs). That is all of its data.

---
[All guides](../README.md)
