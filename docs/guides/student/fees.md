# Fees

**Address:** `/pages/fees.html` · **Who opens it:** students, owners and directors, when the switch is on

## What it is for
Pay the yearly fee by UPI and tell the institute that it was paid.

## How it works
1. The page reads the fee and UPI ID that the owner set, and shows a QR code. On a phone, a button opens the UPI app.
2. The parent pays in their own UPI app.
3. They come back and type the 12-digit reference number (UTR), the date and, if they like, a screenshot.
4. The claim waits until an owner or director finds the payment in the bank and approves it.
5. Approval makes the fee paid for one year. Paying early adds a year to the current end date, so no days are lost.

## Why it works this way
- **No payment company,** so no charge on each payment. The price of that choice is that a person must check each claim.
- **The site cannot see the bank.** A reference number is a claim, not proof. That is why approval is never automatic.
- **Unpaid fees never lock practice.** A child should not lose learning because of a payment.

## The code
| File | Its job |
|---|---|
| `js/feesPage.js`, `js/feesQr.js` | The page and QR code |
| `js/feesData.js`, `shared/fees.js` | Data and checks |
| `api/_feeEmail.js` | Emails the owner about a new claim |

## Data
| Name | What it does |
|---|---|
| `fee_public_settings` | Amount and payee |
| `fee_submit_claim`, `fee_my_claims` | Send and see claims |

## Good to know
- Switches: `fees` (only the owner) and `fee_due_banner` (off), as set in the code.
- Screenshots are in a private folder.
- Staff side: [Fee payments](../owner/fee-payments.md) and [Fee settings](../owner/fee-settings.md).

---
[All guides](../README.md)
