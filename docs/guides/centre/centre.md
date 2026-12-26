# Centre page

**Address:** `/pages/centre.html` · **Who opens it:** centre heads and vice heads for their own centre; owners and directors for any

## What it is for
One page to run one centre: who practised today, students, teachers, staff, settings and backup.

## The tabs
| Tab | What you do there |
|---|---|
| Home | Who practised today, who is waiting for review, who is slipping away |
| Students | Add, edit, switch on or off, reset password, change teacher, turn auto-pause off or on |
| Teachers | Permissions and which students they teach |
| Staff | Vice heads and other posts |
| Settings | Centre details and where the weekly email goes |
| Backup | Download this centre's data |

The open tab is in the address after `#`, so a tab can be bookmarked.

## How it works
1. `centre_panel` returns the centre's people in one answer. The database works out the centre from **your** account.
2. `centre_today` adds today's practice counts.
3. Every change is a database function that checks your rank and centre again.

## Head or vice head?
Both can see the centre and manage students and teachers. Only the **head** (and those above) can delete or restore people, change centre settings, download the backup and appoint a vice head.

## Why it works this way
- **You can only manage people of a lower rank than your own.** A vice head cannot remove the head.
- **One page with tabs,** because a head often works on a phone and should not have to look through menus.
- **The centre comes from your account, not the link,** so changing the address does not open another centre.

## The code
| File | Its job |
|---|---|
| `js/centre.js`, `js/centreModel.js` | The page and its calculations |
| `js/staffHome.js`, `js/practicePulse.js` | The Home tab |
| `js/moveStudent.js` | Change teacher |
| `js/inactivity.js` | Auto-pause labels and the "Turn auto-pause off / on" menu item |
| `api/_centreScope.js` | The same centre check on the server |

## Data
| Name | What it does |
|---|---|
| `centre_panel`, `centre_today`, `practice_pulse`, `inactivity_overview` | Reading (`inactivity_overview`: days left, paused and never-paused students) |
| `centre_update_person`, `centre_update_settings` | Changing |
| `centre_set_teacher_assignments`, `centre_update_teacher_permissions` | Teachers |
| `set_student_auto_pause` | Auto-pause off or on for one student, with a record of who did it |
| `set_person_role` | Posts |
| `centre_backup` | Backup |
| `set_my_report_email` | Weekly email address |

## Good to know
- Sign-in IDs are not mailboxes. A head must type a real email in Settings to get the weekly report.
- Owners and directors looking at a centre see links to Fair play and Community at the bottom of the Home tab. Heads do not, because their menu has both.
- Heads also use [Fair play](../teacher/fair-play.md), [Community](../teacher/community.md) and [Fee payments](../owner/fee-payments.md) for their centre.
- Active students with no practice for 3 to 6 days are listed on the Home tab, so you can call before they are paused.
- **Auto-pause for one student:** on the Students tab, open a student's **Manage** menu and choose **Turn auto-pause off** (the same item then says **Turn auto-pause on**). It shows only while the owner's switch `auto_pause_idle` is on, and not for Graduate, Master and Grandmaster students, who are never paused. The Status column shows the same labels as [Students](../teacher/students.md): "Pauses tonight", "3 days left", "Paused: no practice", "Never paused (level)" and "Auto-pause off".
- If a centre is suspended, its people cannot work in the app, but nothing is deleted.

---
[All guides](../README.md)
