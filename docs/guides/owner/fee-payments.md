# Fee payments

**Address:** `/pages/fee-payments.html` · **Who opens it:** owners and directors; heads and vice heads for their centre

## What it is for
Check UPI claims, record cash and see who still has to pay.

## How it works
1. **Pending** lists claims from students. Look for the reference number in your bank app.
2. **Approve** makes the fee paid for a year. **Reject** needs a reason, which the student sees.
3. **Cash** is recorded with a receipt number and counts at once, because the person taking the money is the check.
4. **Due** and **Paid** show the rest. Any list can be downloaded for Excel.

## Who does what
| | UPI claims | Cash |
|---|---|---|
| Owner, director | Approve or reject | All students |
| Head, vice head | See only | Students of their centre |

## Why it works this way
- **Heads cannot approve UPI,** because the money goes to the institute's account, which they cannot see.
- **The same reference number cannot be used twice.**
- **Every decision is written down,** so a question months later has an answer.

## The code
| File | Its job |
|---|---|
| `js/feePayments.js`, `js/feesData.js` | The page and data |
| `api/_feeEmail.js`, `api/_gmail.js` | Emails, sent from the institute's Gmail |

## Data
| Name | What it does |
|---|---|
| `fee_overview`, `fee_payments_list` | Lists |
| `fee_decide` | Approve or reject |
| `fee_record_cash` | Cash |

## Good to know
- The email about a new claim has no "approve" button on purpose. Someone could press it by accident or forward it.
- Student side: [Fees](../student/fees.md).

---
[All guides](../README.md)
