## Canvas layers

A layer is a surface you draw on freely with a 2D context; vexml controls its size
and position. The score itself sits at `zIndex` 0: positive draws in front, negative
behind, and equal values stack in creation order. A `content` layer is tiled so it
stays sharp on a score of any length: `ctx.canvas` is the layer's element, not a
`<canvas>`, and draws through a `Path2D` or with a `filter` are slower on long scores.

```ts
const background = score.addLayer('content', -1);
background.ctx.fillStyle = 'rgba(0, 0, 255, 0.3)'; // a CanvasRenderingContext2D
background.ctx.fillRect(50, 50, 100, 80);

const foreground = score.addLayer('content', 1);
foreground.ctx.fillRect(50, 50, 100, 80);

background.dispose(); // remove just this layer
```

`addLayer('background')` sits behind the score by default. Omit `zIndex` to take the
kind's default.

To draw beside the staff lines, read them off each part's measures: `measure.getStaves()`
gives one `Stave` per staff, top to bottom, with `getNumber()` (the 1-based staff, as
`Voice.getStave()`), `getLineYs()` (top line first), `getRect()` (left edge to right, top
line to bottom) and `getNoteStartX()` (right of the clef, key and time). All in score
space, like a layer's ctx. In a progressive render a measure has none until its system is
drawn.

```ts
const [first] = score.getParts()[0].getMeasures();
for (const stave of first.getStaves()) {
  stave.getLineYs().forEach((y, i) => foreground.ctx.fillText(`line ${5 - i}`, stave.getRect().x - 40, y));
}
```

## Markers and the loupe

A marker is a solid box over the score with no bitmap, so moving it every frame or pointer
move is cheap on any score length. Prefer it over a layer for anything that tracks a drag
(loop regions, a custom playhead). A negative `zIndex` tints behind the notes.

```ts
const loop = score.createMarker(-1);
loop.show({ x: 120, y: 40, w: 300, h: 180 }, 'rgba(255, 200, 0, 0.3)', { radius: 6 });
loop.hide();
```

A loupe is a magnifier floating over the page, for a finger covering what it drags:

```ts
const loupe = score.createLoupe({ width: 160, height: 100, zoom: 2 });
loupe.show(anchorRect, { x, y }); // anchorRect in score px; floats above it
loupe.configure({ zoom: 3 });
loupe.hide();
```

Both are disposed with the score.
