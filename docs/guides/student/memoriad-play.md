# Memoriad competition stage

**Address:** `/pages/memoriad-play.html` · **Who opens it:** students and all staff

## What it is for
A close copy of the real competition screen, so that the real event feels familiar.

## How it works
1. **Settings:** the event and the preparation time.
2. **Concentration:** a countdown before the questions appear, as in the competition.
3. **Stage:** you answer with the keyboard. Long answers are typed into separate digit boxes.
4. **Results:** the server (`/api/memoriad`) marks everything and saves the score. Preparation time is not counted as solving time.

## Why it works this way
- **It needs a wide screen and a keyboard** (about 1000 pixels or more). The real event uses a computer. Practising ten-digit sums on a small phone would train the wrong habit.
- **Each event has its own scoring** because the competition does. The rules sit on the server, next to the marking.

## The code
| File | Its job |
|---|---|
| `js/memoriadPlay.js` | The four steps |
| `js/answerSlots.js`, `js/stepBoxes.js` | Digit boxes and working boxes |
| `js/memoriadFormat.js` | How numbers are shown |
| `api/memoriad.js`, `api/_memoriad.js` | Questions, marking, saving |

## Good to know
- On a phone the page asks you to use a bigger screen. That is on purpose, not a fault.
- Weekly tests can include Memoriad sections and open this same stage.
- Unusually fast results are saved and sent for a teacher to check.

---
[All guides](../README.md)
