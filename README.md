# Nonograms

A picture-logic puzzle: the numbers beside each row and column give the lengths of the
filled runs in order, and you draw the picture they describe. Every puzzle is solvable by
pure line logic — **you never have to guess.**

Vanilla HTML/CSS/JS, no build step, no dependencies, installable as a PWA.

## Playing

- **Fill** / **Mark** toggle at the bottom; drag along a row or column to paint several
  cells at once.
- **Hint** reveals the next cell the line solver can actually prove — never a random one.
  It also points out a wrong fill first, if you have one.
- **Check** reports how many of your marks are wrong without saying where.
- Undo/redo is unlimited to 300 steps, and the board auto-saves — closing the app loses
  nothing.

### Campaign, stars and unlocking

Four tiers, 50 levels each, difficulty ramping within each tier:

| Tier | Grid | Unlocks |
| --- | --- | --- |
| Sketch | 5×5 | open |
| Draft | 10×10 | open |
| Detail | 15×15 | open |
| Blueprint | 20×20 | after 60 levels cleared |

Stars are three filled cells rather than ★★★ — the game's own vocabulary:

- **3** — solved cleanly and under par
- **2** — solved cleanly (no hints, no mistakes)
- **1** — solved

Par is deliberately generous. Losing a star should come from a hint or a wrong cell, never
from taking your time thinking. A mistake is counted the moment a wrong cell is *filled*,
measured from the board rather than from whether you pressed Check — so a third star means
the same thing for everyone. Stars and best times never go down on a worse replay.

### Daily

One puzzle a day, the same for everyone, seeded from the UTC date and rotating size by
weekday. Solving it extends a streak; miss a day and a **bale** is spent instead of the
streak resetting (you earn one every 7 days, up to 3). The calendar lets you replay any
past day — back-filling counts on the calendar but does not retroactively rewrite the
streak.

### Free play

A random puzzle or a shared code, off the campaign. Records nothing: no stars, no personal
bests, no streak. Every puzzle has a share code (`10-a1b2c3`) that reproduces it exactly.

## Project structure

```
index.html            all screens: home, level map, daily, records, board
styles.css            the "Drafting table" theme — see design-brief.md
js/rng.js             mulberry32 + share-code encoding
js/solver.js          line solver, constraint propagation, difficulty grading
js/generator.js       solver-gated generation (no-guess by construction)
js/par.js             par-time formula — shared by the build script and runtime
js/levels.js          GENERATED level table: [seed, grade, par] × 200
js/meta-config.js     mounts the shared meta-layer for this game
js/game.js            game state — no DOM, headlessly testable
js/sound.js           the "Studio" sound set, Web Audio, no asset files
js/meta-ui.js         home / level map / daily / records / win screen
js/ui.js              board rendering and pointer input
js/meta/              GENERATED — vendored copy of games/_shared/meta
scripts/build-levels.js
test/verify.js        the correctness gate
test/static-server.js local server for play-testing
```

## How it works

**The generator is gated by the solver.** A candidate grid is only served if `propagate()`
— running the line solver over every row and column to a fixpoint — determines every cell
starting from a blank board. That guarantees both the no-guess property and a unique
solution: a second solution would leave unknown cells at the fixpoint. When line logic
stalls, the generator flips a random undetermined cell (that region is where the ambiguity
lives) and re-verifies, rather than throwing the whole grid away.

**Difficulty is measured, not assumed.** `difficultyOf()` reads the solver's own effort:
how much of the grid is still unknown after one full sweep, and how many sweeps were
needed. A puzzle that falls out in one pass is one where every clue is locally forced;
one needing many rounds is one where each deduction only unlocks the next. That score sets
the par time and orders the levels.

**A level is three numbers.** `scripts/build-levels.js` grades 500 candidate seeds per
tier and assigns levels along a difficulty ramp through that tier's achievable range —
per tier, because the easiest 20×20 that exists is already harder than the hardest 5×5.
Only `[seed, grade, par]` ships; the board is rebuilt at runtime from the seed, so the
whole 200-level campaign costs 6.6 kB.

**The meta-layer is shared.** Levels, stars, unlocking, the daily streak, personal bests
and ranking all come from `games/_shared/meta`, mounted by `js/meta-config.js`. The game
calls `Meta.recordWin(...)` in exactly one place. There is no backend yet: results queue
locally and the percentile badge is computed from a baked curve.

## Running the tests

```bash
node test/verify.js
```

1,485 assertions: generator determinism, clues matching their solution, the no-guess
guarantee, share-code round-tripping, and the baked level table (monotone ramp, distinct
seeds, every sampled level regenerating at its recorded grade).

The shared meta-layer has its own gate — run it too:

```bash
node ../_shared/meta/test/verify.js
```

Play it locally:

```bash
node test/static-server.js
```

## Rebuilding generated files

```bash
node scripts/build-levels.js
node ../_shared/sync.js Nonograms_int
```

The first regenerates `js/levels.js` (deterministic — same input, same output). The second
vendors the shared meta-layer into `js/meta/`. **Never edit `js/meta/` directly**; edit
`games/_shared/meta/` and re-sync. The vendored copy is required rather than a
convenience: a service worker can only serve files inside its own scope, so a
`../_shared/` path would 404 offline.

## Deploy

```bash
git add . && git commit -m "meta-layer: levels, stars, daily, records"
git push
```

Point Netlify at the repo (static site, no build command). On iPhone: Safari → Share →
**Add to Home Screen**. Bump `CACHE_NAME` in `sw.js` whenever assets change, or the old
shell keeps being served.
