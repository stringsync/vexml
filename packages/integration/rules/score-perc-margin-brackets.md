### The rule

Leave a single-stave timpani part unbracketed above a square-bracketed percussion section, joining a two-stave percussion instrument (such as marimba) with an inner curly brace inside the percussion bracket. See Behind Bars pp. 533–534.

### The test case

`percussion-section-brackets.musicxml` renders a three-part score with an unbracketed Timpani stave above a square-bracketed percussion `<part-group>` containing a two-stave Marimba (joined by an inner curly brace) and a single-line Snare Drum.

- Measure 1. Left margin shows Timpani unbracketed, the percussion section joined by an outer square bracket, and Marimba joined by an inner curly brace clear of the outer bracket.

### Renderers

- Behind Bars: agrees, leaves Timpani unbracketed above the square-bracketed percussion section and places Marimba’s curly brace cleanly beside the percussion bracket without colliding
- MuseScore: agrees, leaves Timpani unbracketed above the square-bracketed percussion section and places Marimba’s curly brace beside the percussion bracket without cutting through it
- Verovio: unavailable, draws the percussion bracket and leaves Timpani unbracketed but omits the curly brace on Marimba inside the part-group
- OSMD: unavailable, draws the percussion bracket and leaves Timpani unbracketed but omits the curly brace on Marimba inside the part-group

### Checks

1. Does Marimba’s curly brace sit cleanly beside the percussion square bracket without overlapping it, while leaving Timpani unbracketed above?
   Crop: measure 1, part 2, 10 above, 18 below
   Book: p. 534, 0.69 0.20 0.20 0.16
