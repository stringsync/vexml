### The rule

Enclose a principal voice with Schoenberg's *Hauptstimme* (`H` start hook and closing hook) and a secondary voice with *Nebenstimme* (`N` start hook and closing hook) placed directly above the notes, or below for a lower voice in two-voice writing. See Behind Bars p. 496.

### The test case

`score-principal-voice.musicxml` sets three 4/4 measures in treble clef.

- Measure 1. A *Hauptstimme* start and stop bracket encloses four quarter notes above the stave.
- Measure 2. A *Nebenstimme* start and stop bracket encloses two half notes above the stave.
- Measure 3. In a two-voice measure, a *Hauptstimme* start and stop bracket sits below the stave for the lower voice.

### Renderers

- Behind Bars: agrees, draws Hauptstimme `H` and Nebenstimme `N` start hooks at the phrase start and closing hooks at the phrase end, above for upper voices and inverted below for lower voices
- MuseScore: unavailable, omits `<principal-voice>` symbols
- Verovio: agrees, draws start hooks at the phrase start and closing hooks at the phrase end (using plain bracket hooks)
- OSMD: unavailable, omits `<principal-voice>` symbols

### Checks

1. Do the *Hauptstimme* (`H`) and *Nebenstimme* (`N`) start hooks and closing hooks appear cleanly above measures 1–2 and below the lower voice in measure 3?
   Crop: measure 1, 8 above, 8 below
   Book: p. 496, 0.15 0.32 0.70 0.09
