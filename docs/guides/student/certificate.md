# Certificate

**Address:** `/pages/certificate.html` · **Who opens it:** students, teachers and owners, when sharing is switched on

## What it is for
A certificate for a big moment (a badge, a level-up, Star of the Month) that can be saved or printed.

## How it works
1. The link says which moment, not what to print.
2. The page asks the database for that moment and gets the name, centre, level and date.
3. It draws the certificate in the browser and offers a picture or PDF.

## Why it works this way
- **The text comes from the database, not from the link.** Otherwise anyone could make a false certificate by editing the address.
- **Full name on the certificate, first name only on share cards.** A certificate goes on a wall at home. A share card goes on social media, where a child's full name should not be.

## The code
| File | Its job |
|---|---|
| `js/certificate.js` | Draws the certificate |
| `js/shareDialog.js`, `js/shareCard.js` | Share cards |

## Data
| Name | What it does |
|---|---|
| `achievement_share_info` | The moments this student really earned |

## Good to know
- Switch: `achievement_sharing` (default in the code: only the owner).
- If a moment is not in the student's list, no certificate is made.

---
[All guides](../README.md)
