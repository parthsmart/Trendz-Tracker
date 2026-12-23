# Friends

**Address:** `/pages/friends.html` · **Who opens it:** students only

## What it is for
A small and safe social space: friends in your own centre, and a class feed of good news that you can cheer.

## How it works
1. You ask a classmate to be friends.
2. They say yes.
3. **An adult says yes** on the [Community](../teacher/community.md) page. Only then are you friends.
4. The feed fills by itself with happy events, such as a new badge. Nobody writes posts.
5. You react with ready-made reactions. You can hide your own item, stop automatic posts, block, or report.

## Why it works this way
- **No free typing anywhere** means no bullying by message and no phone numbers passed on. It is the strongest safety rule here, and the database enforces it, not only the page.
- **Blocking is silent,** so using it does not cause a fight.
- **One centre only,** so every friend is someone the staff know.

## The code
| File | Its job |
|---|---|
| `js/friends.js`, `js/socialView.js` | The page |
| `js/socialApi.js` | Talks to the server |
| `api/_socialBlocks.js` | Makes blocks count in duels too |

## Data
| Name | What it does |
|---|---|
| `social_home`, `social_feed` | Friends, requests, feed |
| `social_request_friend`, `social_respond_request` | Ask and answer |
| `social_block`, `social_report`, `social_hide_item` | Safety actions |

## Good to know
- Switch: `friends_feed` (default in the code: everyone).
- If a child says "my friend request is stuck", look for it on the Community page. It is probably waiting for an adult.

---
[All guides](../README.md)
