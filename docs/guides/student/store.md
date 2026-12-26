# Store

**Address:** `/pages/store.html` · **Who opens it:** students; staff manage prizes

## What it is for
Somewhere to use what you earned. It has two sides: **prizes and class perks** given by the centre, and the **avatar shop** for your character.

## How it works
1. **Coins** come from practice (1 coin for every 10 XP) and from chests.
2. The page loads your balance, what you own and what is for sale in one request.
3. When you buy, the database checks the price and your balance, writes the purchase and gives the item, all in one step.
4. A class perk or prize becomes a request. Staff mark it given or say no. If they say no, coins are returned.
5. Chests: daily after your first practice, weekly after three quests, and one when you reach a new season tier.

## Why it works this way
- **Coins are not XP.** Spending never lowers your XP, tier or place on a board. Otherwise children would be afraid to spend.
- **No real money.** Coins cannot be bought, so there is no pressure on parents.
- **The chest odds are shown,** and opening the same chest twice gives the same content, so refreshing does not roll again.
- **Balances come from a list of every plus and minus,** not one stored number. Any balance can be explained, and the database refuses to go below zero.
- **Titles are earned, never sold.**

## The code
| File | Its job |
|---|---|
| `js/avatarShop.js`, `js/avatarStore.js` | Avatar shop |
| `js/arena.js` | Prizes and requests |
| `shared/avatarArt.js`, `shared/storeArt.js` | The drawings |

## Data
| Name | What it does |
|---|---|
| `avatar_store_state`, `avatar_buy`, `store_equip` | Shop, buy, wear |
| `chest_claim` | Open a chest |
| `reward_shop`, `reward_request`, `reward_decide` | Prizes |
| `student_coin_ledger` (table) | Every coin in and out |

## Good to know
- This is the only place where students see prizes. The Arena shows them to students only while the Store is switched off.
- Switches: `avatar_store`, `store_extras`, `collectible_cards` (everyone) and `class_perks` (only the owner), as set in the code.
- Older prizes may be priced in XP and use a separate "XP to spend" balance.
- Prices live in the database. `shared/avatarCatalogue.js` is a copy for demo mode, and a test fails if the two differ.

---
[All guides](../README.md)
