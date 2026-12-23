# Home page (landing)

**Address:** `/landing.html` (typing the bare site address brings you here) · **Who opens it:** everyone, no sign-in

## What it is for
This is the shop window. A parent who has never heard of Trendz Abacus should understand in a minute what the classes teach, believe the results, and send an enquiry on WhatsApp. It is not part of the tracker app, so it has no sign-in check and reads no student data.

## What you see
A page that looks like a maths notebook: grid paper, a red margin, handwriting headings. It has a sum the visitor can answer, a 3D abacus that shows each answer, how children learn, the World Championship stages by year, records, courses, videos and an enquiry note.

## How it works
1. The browser downloads plain HTML and CSS. All the text is already in the page, so it can be read before any JavaScript runs.
2. `js/home.js` starts the column sum. It makes the numbers in the browser, checks your answer in the browser, and gives harder sums after right answers. Nothing is saved, so there is nothing to protect on a server.
3. After the page has first been drawn, `js/home.js` downloads the 3D library (three.js) and `js/abacus3d.js`. Until then a picture of the abacus is shown. A device that cannot do 3D simply keeps the picture.
4. YouTube videos load only when you press play. Before that you see a picture.
5. The enquiry opens WhatsApp with a message already written. The site itself stores nothing the parent types.

## Why it works this way
- **The 3D part loads late** because it is by far the heaviest thing on the page. Loading it first would leave slow phones looking at a blank screen.
- **Videos wait for a tap** because a YouTube player downloads a lot of code, and YouTube starts tracking as soon as it loads.
- **WhatsApp instead of a form** means no database table of parents' phone numbers to look after.

## The code
| File | Its job |
|---|---|
| `landing.html` | All text and structure |
| `css/notebook.css` | The notebook look shared by all four public pages |
| `css/home.css` | Styles only this page needs |
| `js/home.js` | Sum game, stage rail, enquiry, starts the 3D abacus |
| `js/abacus3d.js` | The 3D model |
| `js/notebookShell.js` | Top bar, phone menu, tap-to-play videos |
| `js/usage.js` | Counts the visit without identifying the visitor |

## Good to know
- The bare address `/` is sent here by a redirect in `vercel.json`. Two cases skip the redirect and go to sign in: the installed app, and a link that carries a "return to" page.
- If you change the 3D model, make its waiting picture again too, or the picture and the model will not match.
- Pictures are kept by browsers for a day. To show a new picture at once, give it a new file name.
- Everything here is public marketing text. Check facts such as medal counts by hand, because no database feeds them.

---
[All guides](../README.md)
