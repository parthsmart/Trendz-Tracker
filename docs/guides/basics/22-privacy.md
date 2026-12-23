# Privacy and children's data

## The main idea
**What we do not collect cannot be lost.** Most users are children, so for each new box in a form the first question is "do we need this at all?"

## What we keep, and what we do not
| Kept | Not kept |
|---|---|
| Name, ID, level, centre | Home address |
| Practice and test results | Date of birth |
| Attendance | Parents' phone numbers |
| Photo and motto, if the child adds them | The child's email |
| Fee claims | Card or bank details |

## Who sees what?
| | The child | Classmates | Teacher | Head | Owner, director |
|---|---|---|---|---|---|
| Detailed scores | Yes | No | Own students | Own centre | Yes |
| Name on boards | Yes | First name and initial | Yes | Yes | Yes |
| Full name | Yes | No | Yes | Yes | Yes |

## Choices that come from this
- Friends need an adult's yes, and there is no free typing between children.
- Photos are in a private folder, with links that expire.
- Share pictures show the first name and centre only.
- Recordings of classes are for owners and directors only.
- Visit counts say "someone opened the Progress page", never who. See below.

## How visits are counted
1. The page tells **our own server** four things: the page name, student or staff or visitor, phone or computer, and a random number for this tab that is gone when the tab closes.
2. Our server passes that to a counting service called PostHog. The browser never talks to PostHog, so it never sees the child's internet address.
3. Browsers that ask not to be tracked are not counted. A page missing from `shared/sitePages.js` is never counted.

The counts work only while two PostHog settings exist in Vercel. Remove them and release again to stop. Code: `js/usage.js`, `api/_usage.js`.

## When you add something new
1. Do we need it?
2. Who can see it, and is that rule in the database?
3. Does the [privacy page](../public/privacy.md) still tell the truth?

The strict rules are in `docs/CONSTRAINTS.md`. This code is public, so never put a password, a key, a real child's name or a private number in a file, a comment or a screenshot.

---
[All guides](../README.md)
