# Roles and permissions

## The ladder
| Role | Rank | Sees |
|---|---|---|
| Owner | 100 | Everything |
| Director | 80 | Every centre |
| Centre head | 60 | Their centre |
| Vice centre head | 50 | Their centre, with fewer rights |
| Teacher | 30 | Students assigned to them |
| Student | 10 | Themselves |

## Three rules that explain most situations
1. **You can only manage people below you.** Only owners can manage other owners.
2. **Nobody can change their own role.**
3. **There must always be one active owner,** so nobody can lock the whole institute out.

## Teachers need two yeses
A teacher needs the **permission** (for example "review scores") and the **student** (an assignment). If a teacher says a page is empty, check both.

## Why the code says "admin"
The site began with one centre and one "admin". When centres came, that role became owner and director. In the code, `admin` still means "owner or director". For example `requireAuth(['admin'])` lets both in. A centre head is **not** an admin there.

## Which home page?
| Role | Home |
|---|---|
| Owner, director | `/pages/admin.html` |
| Centre head, vice head | `/pages/centre.html` |
| Teacher | `/pages/teacher.html` |
| Student | `/pages/student.html` |

## Why staff can practise too
Teachers and above can use the practice modes for themselves. It counts on the Streak board only and gives no XP, so adults never push children down on the other boards.

## Where in the code
`js/roles.js` for the browser. The same ranks are in the database (`supabase/migrations/30_multi_centre_schema.sql`), and those decide.

---
[All guides](../README.md)
