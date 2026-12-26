# Soft delete and history

## Nothing important is really deleted
When you press Delete on a student, the row stays and gets a mark: deleted on this day by this person. Every page skips marked rows. **Restore** takes the mark away, and the student is back with all scores, XP and history.

## Off, paused and deleted
| State | Can sign in | In lists | Comes back by |
|---|---|---|---|
| Active | Yes | Yes | |
| Switched off by staff | No | Staff see it as inactive | Switch on |
| Paused for no practice | No, with its own message | Staff see it as inactive | Switch on |
| Deleted | No | No | Restore |

## Other things that are kept
- **Categories** are switched off, not deleted.
- **Centres** are archived.
- **Weekly tests** that were removed can be brought back for 30 days.
- **Rounds** can be deleted only when they are empty.

## Why?
1. A wrong click must be easy to undo.
2. Old scores point to other rows. A missing category would leave scores without a name.
3. A child who returns after a year finds everything as it was.

## The history tables
| Table | Remembers |
|---|---|
| `result_audit` | Changes to scores |
| `profile_audit` | Changes to a person's details |
| `student_activation_log` | Students switched on or off, and auto-pause turned off or on |
| `role_audit` | Roles, centres, fees |
| `teacher_audit_log` | Teachers' permissions and students |
| `feature_flag_audit` | Switches, and that the people in a beta changed |
| `fair_play_audit` | Fair play decisions |

They are written by the database, not by the page, so no page can forget to do it.

## When a family asks for real deletion
That is a legal request, not a click. Use the contact on the privacy page and have it done on purpose, because it cannot be undone.

---
[All guides](../README.md)
