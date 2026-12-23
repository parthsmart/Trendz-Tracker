# Fee settings

**Address:** `/pages/fee-settings.html` · **Who opens it:** the owner can change; directors can only read

## What it is for
Set the UPI ID, the name parents see, the yearly fee and who gets an email about new claims.

## How it works
1. The page reads the settings and checks what you type, such as the form of a UPI ID.
2. The database checks again and accepts a change only from an owner.
3. The students' QR code uses the new values at once.

## Why it works this way
- **Only the owner,** because whoever changes the UPI ID decides where the money goes. It is the most sensitive setting on the site.
- **Not in the code,** because the code is public and the payee is private business information.
- **Directors do not see the notification emails,** since they do not need them.

## The code
| File | Its job |
|---|---|
| `js/feeSettings.js` | The page |
| `shared/fees.js` | The checks |

## Data
| Name | What it does |
|---|---|
| `fee_settings_get`, `fee_settings_save` | Read and save |
| `fee_audit_recent` | Recent changes |

## Good to know
- After a change, scan the QR code yourself and check the name before you tell parents.
- A new amount applies to new claims. Fees already approved stay as they are.

---
[All guides](../README.md)
