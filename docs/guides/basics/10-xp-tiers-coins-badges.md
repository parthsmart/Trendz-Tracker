# XP, tiers, coins and badges

## Words that are easy to mix up
| Word | Meaning | Changes |
|---|---|---|
| **Level** | The class, set by a teacher ("Level 3", "Master") | When staff change it |
| **XP** | Points for practice | Every round |
| **Tier** | Your XP this season: Bronze to Legend | Starts again each season |
| **League** | Your weekly group: Sprout, Sapling, Oak, Summit, Galaxy | Every week |
| **Coins** | Money for the store | When you earn or spend |
| **Rank** | Your place on a board | All the time |

"Master" is a class level. The tier with that name was renamed **Elite** so that the two are not confused.

## How much XP does a round give?
| Part | XP |
|---|---|
| Finishing with at least half right | 10 (otherwise 5) |
| Accuracy | up to 10 (90% gives 9) |
| All right, with 5 or more questions | 10 |
| One for every 3 right answers | up to 10 |

Memoriad and Jr.MCWC count **double**, because they take longer. Beating your own best adds **25**.

**Example.** 27 right out of 30: 10 + 9 + 0 + 9 = **28 XP**.

## Less XP after many rounds in a day
| Rounds that day | XP |
|---|---|
| 1 to 20 | full |
| 21 to 40 | half |
| after that | a quarter |

This rewards coming back tomorrow over playing for five hours today.

## Tiers
In a normal month: Silver from 300 XP, Gold 1,000, Platinum 2,500, Diamond 5,000, Elite 9,000, Legend 15,000. In an 8-week themed season the numbers are higher to match the longer time.

## Coins and chests
- 1 coin for every 10 XP from practice.
- **Daily chest:** after your first round of the day.
- **Weekly chest:** after three quests. Practise on 4 days, finish 15 rounds, and a third one that changes each week.
- **Tier chest:** when you reach a new tier in a season.

Spending coins never lowers XP. The chances in chests are shown, and there is no real money anywhere.

## Personal bests
Only like is compared with like: the same category and the same time. You need at least 70% right. For Flash, every answer must be right, and a faster speed is a better best.

## Who gives all this?
The database, by itself, when a trusted score is saved. No page has a way to give XP. That is why XP can be believed.

## Where in the code
`supabase/migrations/23_phase23_xp_and_personal_bests.sql`, then `27`, `28`, `44`, `50` and `57`. On the page: `js/xpRewards.js`.

---
[All guides](../README.md)
