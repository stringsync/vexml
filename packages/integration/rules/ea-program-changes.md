### The rule

Mark program changes with a framed label (`Prog. 2`, `Prog. 3`) and minimal verbal description above the stave at their exact point of occurrence, clear of rehearsal marks, tempo markings, and notes, and box technician `Fader:` instructions below the stave. See Behind Bars p. 604.

### The test case

`ea-program-changes.musicxml` places square rehearsal `S` and bold `Lento` in measure 1, boxed `Prog. 2` with `(gliss. + reverb.)` in measure 2, and boxed `Prog. 3` with `(sampled vc.)` above and boxed `Fader: pp` below in measure 3 on a bass-clef Cello stave.

- Measures 1–3. All above-stave rehearsal, tempo, program-change, and verbal labels and the below-stave boxed `Fader: pp` label render cleanly without colliding.

### Renderers

- Behind Bars: agrees, places framed program labels with brief descriptions above the stave and boxed fader labels below
- MuseScore: agrees, stacks boxed `Prog. 2` and `Prog. 3` with their descriptions cleanly above the stave and boxed `Fader: pp` cleanly below
- Verovio: agrees, stacks boxed `Prog. 2` and `Prog. 3` with their descriptions above the stave and boxed `Fader: pp` below
- OSMD: unavailable, omits rectangular enclosures on `<words>` and places `Fader: pp` above the stave colliding with descriptions

### Checks

1. Is framed `Prog. 2` with its description `(gliss. + reverb.)` placed cleanly above measure 2 without collisions?
   Crop: measure 2, 12 above, 6 below
   Book: p. 604, 0.08 0.37 0.80 0.13
2. Is framed `Prog. 3` with `(sampled vc.)` placed cleanly above measure 3 and boxed `Fader: pp` cleanly below without collisions?
   Crop: measure 3, 12 above, 12 below
   Book: p. 604, 0.08 0.37 0.80 0.13
