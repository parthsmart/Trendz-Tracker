# Live duels and realtime

## Asking and telling
Normally a page **asks** and the server answers, like sending a letter. In a race that is too slow. **Realtime** is more like an open phone call: the page keeps a line open and the server speaks when something happens.

## Three kinds of line
| Line | Used for |
|---|---|
| The lobby | Who is online now |
| Your own line | "Someone has challenged you" |
| The duel's line | Scores during one race |

These lines are private. The database decides who may listen to which.

## How both start at the same moment
Two phones never have exactly the same clock. The server says "start at this moment", and each phone first works out how far its own clock is from the server's. So a wrong phone clock gives no advantage.

## Who decides if an answer is right?
The database, one answer at a time. Only its marks count for the score, the rating and XP.

The page does not wait for it, though. It works out the sum on the screen itself, so when the last digit is typed the player sees at once: "right" opens the next sum, "wrong" keeps the same one. The try goes to the database in the background. If the two ever disagree, the page goes back to where the database says it is.

After a wrong answer the database takes the next one a second later, so that guessing does not pay. The page keeps answers in a queue meanwhile, and makes the player wait only from the second wrong try on a sum.

## What if the internet drops?
The page asks for the whole state now and then, and again when it comes back. It draws the race from the server's times, so a message that got lost does no harm. Answers wait in the page's queue and are sent again until they arrive, up to 2 seconds after the end.

## Rating
Everybody starts at 1000. The system is the one used in chess (Elo):
- Beating someone stronger gives more than beating someone weaker.
- A narrow result moves the rating a little, a clear one more.
- The winner never loses rating.

The questions also get harder as the rating rises.

## Why race a ghost?
With a small number of students, often nobody else is online. A ghost is a replay of an earlier run, so a child never waits long. Ghost races count for less, and "beat my best" races do not change the rating.

## Moving on without a clock
Battle royale and tournaments have no program running in the background. When any player's page asks "what is happening?", the database first does whatever is due, such as ending a round, and then answers. It is cheaper and has fewer parts that can fail.

## Where in the code
`js/liveDuel.js`, `js/duelPresence.js`, `api/_liveDuels.js`, `shared/liveDuel.js`, `docs/realtime-duels-design.md`

---
[All guides](../README.md)
