# Franchise and sponsors page

**Address:** `/franchise.html` · **Who opens it:** everyone

## What it is for
It speaks to two groups: people who want to open a Trendz centre, and sponsors who may support students. It explains the offer and collects an enquiry.

## How it works
1. The visitor fills in a short form on the page.
2. `js/site-pages.js` checks that the needed boxes are filled, then joins the answers into one message.
3. It opens WhatsApp with that message ready. The visitor presses send in WhatsApp.

The form never sends anything to our server or database.

## Why it works this way
- The team already answers enquiries on WhatsApp, so messages arrive where someone is looking.
- Personal details that are never stored can never leak, and the privacy page stays short.

## The code
| File | Its job |
|---|---|
| `franchise.html` | Text and forms |
| `js/site-pages.js` | Builds the WhatsApp message |
| `css/notebook.css`, `css/pages.css` | Look |

## Good to know
- If the visitor closes WhatsApp without sending, no enquiry exists anywhere. The site cannot tell you how many people did that.
- If the enquiry number changes, search the public pages and `js/` for the old number, because it is written in more than one place.
- A new centre inside the app is created on the [Network page](../owner/network.md), not here.

---
[All guides](../README.md)
