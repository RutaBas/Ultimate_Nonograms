# Swipe-select (drag-to-paint) on a grid — a portable guide

This explains how the "drag your finger/mouse across cells to fill a run" interaction
in Nonograms works, written so you can drop the same interface into another grid game
(Minesweeper flagging, Sokoban, a paint tool, Sudoku pencil-marks, etc.).

The whole thing lives in [`js/ui.js`](../js/ui.js) — look for the `pointer input`
section. There is no library; it's ~80 lines of Pointer Events plus a bit of CSS.

---

## The 7 ideas that make it work

1. **One code path for mouse + touch** — use Pointer Events (`pointerdown` /
   `pointermove` / `pointerup` / `pointercancel`), never separate mouse/touch handlers.
2. **`touch-action: none` + `preventDefault()`** — otherwise a drag scrolls or
   zooms the page on mobile instead of painting.
3. **Find the cell by math, not by DOM events** — compute row/col from the pointer's
   `clientX/Y` against the grid's bounding rect. Touch does **not** fire per-cell
   `mouseover`, so you cannot rely on each cell's own events during a drag.
4. **Pointer capture** — `grid.setPointerCapture(pointerId)` keeps events flowing to
   the grid even when the finger slides outside it.
5. **The first cell decides the action** — whatever the starting cell's transition is
   (empty→filled, filled→empty, …) becomes the action applied to the whole stroke.
   This is what makes drags feel predictable: dragging never both fills *and* clears.
6. **Axis lock** — once the pointer clearly moves horizontally or vertically, lock the
   stroke to that row or column. Straight runs are what these games actually need.
7. **One drag = one undo entry** — accumulate every changed cell in a list during the
   drag and commit it once on `pointerup`.

Two supporting details that prevent bugs:

- **Interpolation** — pointermove fires sparsely; a fast drag can jump several cells.
  Fill every cell *between* the last handled cell and the current one, so no gaps.
- **An `applied` Set** — a cell can be visited multiple times in one stroke (jitter,
  back-and-forth). Track which cells this stroke already touched so each is painted
  at most once and the undo list has no duplicates.

---

## Required CSS

On the grid container:

```css
#grid {
  touch-action: none;          /* critical: stop the page scrolling on drag */
  -webkit-user-select: none;   /* stop text selection while dragging */
  user-select: none;
  -webkit-touch-callout: none; /* stop iOS long-press copy/paste popup */
}
```

(In Nonograms the callout/user-select rules sit on `#board`, which wraps `#grid`;
either works as long as they cover the draggable area.)

---

## The model in one object

While a drag is in progress, all its state lives in one `drag` object (or `null` when
idle). Nothing else needs to know a drag is happening:

```js
drag = {
  pointerId,        // so we ignore other pointers (multitouch)
  action,           // { from, to }  — decided by the first cell
  r0, c0,           // where the stroke started
  lastR, lastC,     // last cell we painted (for interpolation)
  axis: null,       // null until locked, then "row" | "col"
  applied: new Set,// cell indices already painted this stroke
  changes: [],      // [{ i, from, to }] — becomes one undo entry
};
```

`action` is the key abstraction. Adapt `actionFor(state, mode)` to your game — it maps
"what is in this cell right now" + "what mode am I in" to `{from, to}`, or returns
`null` to mean "do nothing" (e.g. tapping a filled cell in X-mode). Everything
downstream is generic.

---

## The code (verbatim from this game)

### Locate the cell under the pointer

`clampInside` is the difference between *starting* a stroke (must be inside the grid,
else return `null`) and *continuing* one (a finger dragged past the edge should clamp
to the last row/col, not cancel).

```js
function cellFromEvent(e, clampInside) {
  const rect = els.grid.getBoundingClientRect();
  const bw = 2; // grid border width — subtract it so row 0 / col 0 line up
  let c = Math.floor((e.clientX - rect.left - bw) / cellPx);
  let r = Math.floor((e.clientY - rect.top - bw) / cellPx);
  const n = Game.size;
  if (clampInside) {
    c = Math.max(0, Math.min(n - 1, c));
    r = Math.max(0, Math.min(n - 1, r));
    return { r, c };
  }
  if (r < 0 || c < 0 || r >= n || c >= n) return null;
  return { r, c };
}
```

> `cellPx` is the current pixel size of one cell (recomputed on resize). Subtract any
> border/padding on the grid box (`bw`) or your indices drift by one near the edges.

### Paint one cell (dedup + interpolation helper)

```js
function dragApply(r, c) {
  const i = r * Game.size + c;
  if (drag.applied.has(i)) return;       // already painted this stroke
  drag.applied.add(i);
  if (Game.board[i] !== drag.action.from) return; // only cells matching the action
  Game.board[i] = drag.action.to;
  drag.changes.push({ i, from: drag.action.from, to: drag.action.to });
  renderCell(i);                          // + refresh any per-line UI here
}
```

The `!== action.from` guard is what enforces "the first cell decides." If you started
by filling empties, cells that are already filled (or X-ed) are skipped — the stroke
only affects cells in the same starting state.

### Move: lock the axis, then interpolate

```js
function dragTo(r, c) {
  // decide the axis the first time the pointer leaves the start cell
  if (drag.axis === null && (r !== drag.r0 || c !== drag.c0)) {
    drag.axis = Math.abs(c - drag.c0) >= Math.abs(r - drag.r0) ? "row" : "col";
  }
  if (drag.axis === "row") r = drag.r0;   // project onto the locked line
  else if (drag.axis === "col") c = drag.c0;
  else return;                            // not locked yet (still on start cell)

  // fill every cell between the last one and here — pointermove is sparse
  if (drag.axis === "row") {
    const step = c >= drag.lastC ? 1 : -1;
    for (let x = drag.lastC; x !== c + step; x += step) dragApply(drag.r0, x);
    drag.lastC = c;
  } else {
    const step = r >= drag.lastR ? 1 : -1;
    for (let x = drag.lastR; x !== r + step; x += step) dragApply(x, drag.c0);
    drag.lastR = r;
  }
}
```

### The event wiring

```js
grid.addEventListener("contextmenu", (e) => e.preventDefault()); // allow right-drag

grid.addEventListener("pointerdown", (e) => {
  if (gameOver || drag) return;
  e.preventDefault();
  const pos = cellFromEvent(e, false);
  if (!pos) return;
  const i = pos.r * cols + pos.c;

  // pick the mode (here: right-click / ctrl = the "X" mode, else current mode)
  const useMode =
    e.pointerType === "mouse" && (e.button === 2 || e.ctrlKey) ? "x" : mode;
  const action = actionFor(board[i], useMode);
  if (!action) return;                    // nothing to do for this cell+mode

  drag = { pointerId: e.pointerId, action, r0: pos.r, c0: pos.c,
           lastR: pos.r, lastC: pos.c, axis: null,
           applied: new Set(), changes: [] };
  try { grid.setPointerCapture(e.pointerId); } catch (err) {}
  dragApply(pos.r, pos.c);                // paint the start cell immediately
});

grid.addEventListener("pointermove", (e) => {
  if (drag && e.pointerId === drag.pointerId) {
    e.preventDefault();
    const pos = cellFromEvent(e, true);   // clamp — finger may be off-grid
    dragTo(pos.r, pos.c);
  }
});

grid.addEventListener("pointerup", (e) => {
  if (drag && e.pointerId === drag.pointerId) endDrag(true);   // commit
});
grid.addEventListener("pointercancel", (e) => {
  if (drag && e.pointerId === drag.pointerId) endDrag(true);
});
```

### Commit as a single undo step

```js
function endDrag(commit) {
  if (!drag) return;
  const changes = drag.changes;
  drag = null;
  if (!changes.length) return;
  if (commit) {
    commitToUndoStack(changes);   // push ONE entry: [{i, from, to}, ...]
  } else {                        // roll back (e.g. cancelled stroke)
    for (const ch of changes) { board[ch.i] = ch.from; renderCell(ch.i); }
  }
}
```

Because the board is already mutated cell-by-cell during the drag (so the user sees
live feedback), `endDrag` doesn't re-apply anything — it just records the accumulated
`changes` as one undo entry. `undo()` walks the list restoring `from`; `redo()`
restores `to`.

---

## A single tap is just a zero-length drag

Notice there's no separate click handler. `pointerdown` paints the start cell,
`pointerup` with no movement commits a one-cell `changes` list. Tap and drag are the
same gesture, which keeps behavior consistent and the code small.

---

## Porting checklist

- [ ] Put `touch-action: none` + the `user-select`/`callout` rules on your grid element.
- [ ] Rewrite **`actionFor(state, mode)`** for your game's cell states and modes.
      This is the only truly game-specific piece.
- [ ] Make sure `cellFromEvent` subtracts your grid's border/padding and uses your
      actual cell pixel size.
- [ ] Point `dragApply` at your board array + your `renderCell` (and any per-row/col
      UI you update incrementally).
- [ ] Hook `endDrag(true)`'s commit into your undo system (or just drop undo and mutate
      directly if the game doesn't need it).
- [ ] If you don't want axis-locking (free 2D painting, like a drawing tool), delete the
      axis block in `dragTo` and call `dragApply(r, c)` on the raw cell each move — but
      then interpolate along the line between `(lastR,lastC)` and `(r,c)` (Bresenham)
      instead of along a single axis.

## Gotchas that cost real debugging time here

- **Service worker cache during dev.** If you register a cache-first SW, the browser
  will keep serving the *old* `ui.js`/CSS after you edit. Unregister the SW and clear
  caches (or hard-reload) when a change "doesn't take."
- **Border offset.** Forgetting to subtract the grid border (`bw`) makes the last row
  and column mis-hit by one cell — only visible near the edges, easy to miss.
- **Multitouch.** Always gate handlers on `e.pointerId === drag.pointerId` so a second
  finger doesn't hijack an in-progress stroke.
