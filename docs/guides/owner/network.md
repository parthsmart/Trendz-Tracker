# Network (centres and staff)

**Address:** `/pages/network.html` · **Who opens it:** owners and directors

## What it is for
Create and manage centres and schools, appoint people, move students between centres and open duels between centres.

## How it works
1. The page lists centres, people and posts. The database allows this only for owners and directors.
2. **New centre:** name and a short code. The code becomes the start of its IDs, for example `BAR` in `BAR_07`.
3. **Change a role:** always through `set_person_role`, which checks rank, writes a record and makes sure there is always at least one active owner.
4. **Move a student:** `move_student` changes the centre and the teacher together. ID, XP and history stay.
5. **Suspend** stops a centre for now. **Archive** closes it, and only works when nobody is left in it.

## Why it works this way
- **Nobody can change their own role,** so a stolen or careless account cannot promote itself.
- **You can only manage people below you.** Only an owner can manage owners.
- **The default centre cannot be suspended,** because new students go there when no centre is chosen.
- **Every role change is written down** and cannot be edited.

## The code
| File | Its job |
|---|---|
| `js/network.js`, `js/networkModel.js` | The page and its calculations |
| `js/moveStudent.js` | The move window |
| `api/_networkStaff.js` | Creates staff accounts |
| `js/roles.js` | Ranks |

## Data
| Name | What it does |
|---|---|
| `centres`, `centre_staff` (tables) | Centres and posts |
| `centre_visibility` (table) | Which centres may meet in duels |
| `role_audit` (table) | The record of changes |

## Good to know
- Choose the centre code with care. IDs already given do not change if the code changes.
- With the open matchmaking switch on, live duels already reach across centres without the permissions set here.
- Design and reasons: `docs/MULTI_CENTRE_DESIGN.md`.

---
[All guides](../README.md)
