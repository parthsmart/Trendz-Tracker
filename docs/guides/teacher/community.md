# Community

**Address:** `/pages/community.html` · **Who opens it:** teachers, heads, directors and owners

## What it is for
The adults' side of [Friends](../student/friends.md): approve friendships, handle reports and keep the feed kind.

## Where to find it
Teachers: in the menu, under More. Heads: in the menu, under Watch. Owners and directors: open a centre from [Network](../owner/network.md); the link is on its Home tab.

## How it works
1. **Friend requests** arrive after both children have said yes. You approve or decline.
2. **Reports** show what was reported and the reason chosen. You can remove the item, end a friendship or close the report.
3. A removed item can be brought back.
4. Heads can switch friends, feed or reactions off for the whole centre.

## Why it works this way
- **An adult always sees a new friendship.** This is the main child-safety rule of the site.
- **You see only your own students,** heads see their centre, owners and directors see everything. The database makes this list.

## The code
| File | Its job |
|---|---|
| `js/community.js` | The page |
| `js/socialApi.js` | Shared calls |

## Data
| Name | What it does |
|---|---|
| `social_mod_queue` | What is waiting for you |
| `social_decide_request`, `social_handle_report` | Decisions |
| `social_remove_item`, `social_end_friendship` | Actions |
| `social_update_settings` | Centre switches |

## Good to know
- Look here at least once a week. A request nobody answers looks like a broken button to a child.
- Students are not told who reported them.

---
[All guides](../README.md)
