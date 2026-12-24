# Live duels and realtime

## Asking and telling
Normally a page **asks** and the server answers, like sending a letter. In a race that is too slow. **Realtime** is more like an open phone call: the page keeps a line open and the server speaks when something happens.

## Three kinds of line
| Line | Used for |
|---|---|
| The online line | Changes to the Online now list. Only pages showing the list open it |
| Your own line | "Someone has challenged you" |
| The duel's line | Scores during one race |

These lines are private. The database decides who may listen to which.

## How do we know who is online?
1. Each open page tells the database "I am here" about every 45 seconds, and also when a round starts or ends.
2. When you leave the site or close the tab, the page says "I left". Going to another page of the site says nothing, so your name does not blink.
3. The database gathers the changes of a few seconds into one message for the pages that show the list.
4. A device that says nothing for 75 seconds is taken off.

**Why not let the pages tell each other?** It is the easy way, and it was the first one. But each move then goes to everyone: 10 students make about 100 messages, 1,000 students a million. Asking the database grows only as fast as the number of students.

**Old Android apps** (1.1 or older) know only the first way. While the switch `old_app_lobby` is on, both ways run side by side, so all students see each other. The first way still has its limit, so the list is ready for thousands only after that switch is off.

## How both start at the same moment
Two phones never have exactly the same clock. The server says "start at this moment", and each phone first works out how far its own clock is from the server's. So a wrong phone clock gives no advantage.

## Who decides if an answer is right?
The database, one answer at a time. The page shows your count at once so that it feels quick, but the real score is the database's.

## What if the internet drops?
The page asks for the whole state now and then, and again when it comes back. It draws the race from the server's times, so a message that got lost does no harm.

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
`js/liveDuel.js`, `js/duelPresence.js`, `js/duelOnline.js`, `supabase/migrations/76_online_now.sql`, `api/_liveDuels.js`, `shared/liveDuel.js`, `docs/realtime-duels-design.md`

---
[All guides](../README.md)
