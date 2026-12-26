# Why the server marks the answers

## The problem
A web page is open to its reader. Anyone can press F12 and see what the page received. If the answers came with the questions, a curious child would find them in a day, and then XP, leagues and boards would mean nothing.

## The solution
1. **Start:** the server makes the questions, saves the answers in the database and sends only the questions.
2. **Play:** the browser shows them and collects what is typed.
3. **Submit:** the browser sends the typed answers, not a score.
4. **Mark:** the server compares, checks its own clock and saves the score.

The browser never says "I got 48 out of 50". It says "here is what I typed".

## What about a slow internet connection?
The time limit is checked with a little extra time, so an honest child on a weak phone network is not refused.

## Does every mode work like this?
| Mode | Who marks | Counts for XP? |
|---|---|---|
| Basics online, Elements, Memoriad, Flash, weekly tests, online Jr.MCWC, live duels | Server or database | Yes, except weekly tests |
| Rush | Browser at once, then the server again | Yes, the server's number |
| Simple | Browser | No |
| National Competition practice | Browser | No |
| Calling Rounds, Abacus | Browser | Not saved |
| Scores typed from paper | The student types them | Only after a teacher verifies |

The rule behind the table: **the more a score is worth, the less we trust the browser.**

## Why one round can be sent only once
The round is marked "submitted" in the same moment as it is saved. A second press, or a retry after a bad connection, finds it closed and does not make a second score.

## Where in the code
`api/drill.js`, `api/_drills.js`, `api/_memoriad.js`, `api/_jmcwcGrade.js`, and ADR-031 to ADR-033 in `docs/DECISIONS.md`

---
[All guides](../README.md)
