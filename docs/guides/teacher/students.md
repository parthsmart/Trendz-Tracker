# Students

**Address:** `/pages/students.html` · **Who opens it:** teachers (their own students), owners and directors (all)

## What it is for
The list of students: find, open, switch on or off, and, for owners and directors, add, reset passwords and delete.

## How it works
1. The page reads the profiles you may see. The database decides which those are.
2. Search and level filters work in the browser, so they are instant.
3. **Adding a student** goes through the server (`/api/create-student`), because creating a login needs a secret key that a browser must never have. The database gives out the next ID, such as `BAR_07`.
4. **Switching off** stops sign-in and removes the student from boards and lists. Everything they did is kept.
5. **Deleting** hides the student everywhere. An owner or director can bring them back.

## Why it works this way
- **IDs are given by the database** one at a time, so two people adding students at the same second never get the same one.
- **Nothing is really deleted** (soft delete). A wrong click must not destroy years of a child's work.
- **The first password is set by staff** because children have no email for a link.

## The code
| File | Its job |
|---|---|
| `js/admin.js` | The page (an old file name; it is the student list) |
| `js/api.js` | Calls for create, reset, on/off, delete, restore |
| `js/profileEditor.js` | Edit name and level, see changes |
| `js/inactivity.js` | Days since last practice |
| `api/create-student.js`, `api/reset-password.js` | The parts that need the secret key |

## Data
| Name | What it does |
|---|---|
| `profiles` (table) | One row for each person |
| `set_student_active` | On and off, with a record of who did it |
| `admin_soft_delete_profile`, `admin_restore_profile` | Delete and bring back |

## Good to know
- Pausing after 7 days without practice happens only while the owner's switch `auto_pause_idle` is on (default in the code: off). Graduate, Master and Grandmaster students are never paused. For any other student, staff can press "Turn auto-pause off".
- An ID is never used twice and never changes, even if the student moves to another centre.
- "Hide from leaderboards" does not stop the student from practising or duelling.
- See [Soft delete](../basics/18-soft-delete-and-history.md).

---
[All guides](../README.md)
