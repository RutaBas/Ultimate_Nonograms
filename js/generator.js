"use strict";

/* Puzzle generation.

   A puzzle is only served if `propagate` starting from a blank board fully
   determines every cell — i.e. it is solvable by line logic alone with no
   guessing, which also implies the solution is unique.

   Everything random is drawn from one mulberry32 stream seeded with the
   puzzle seed, so generate(size, seed) is deterministic and share codes
   reproduce the exact same puzzle. */

/* browser: globals from rng.js / solver.js; Node: require them */
if (typeof module !== "undefined" && module.exports) {
  var { mulberry32 } = require("./rng.js");
  var { FILLED, propagate } = require("./solver.js");
}

function lineClues(get, size) {
  const clues = [];
  let run = 0;
  for (let i = 0; i < size; i++) {
    if (get(i) === 1) run++;
    else if (run > 0) {
      clues.push(run);
      run = 0;
    }
  }
  if (run > 0) clues.push(run);
  return clues.length ? clues : [0];
}

function deriveClues(solution, size) {
  const rowClues = [];
  const colClues = [];
  for (let r = 0; r < size; r++) {
    rowClues.push(lineClues((c) => solution[r * size + c], size));
  }
  for (let c = 0; c < size; c++) {
    colClues.push(lineClues((r) => solution[r * size + c], size));
  }
  return { rowClues, colClues };
}

const GEN_DENSITY = 0.55;
const GEN_MAX_ATTEMPTS = 500;

function generate(size, seed) {
  const rand = mulberry32(seed);
  const cells = size * size;
  const maxRepairs = cells;
  const blank = new Uint8Array(cells);

  for (let attempt = 0; attempt < GEN_MAX_ATTEMPTS; attempt++) {
    const solution = new Uint8Array(cells);
    for (let i = 0; i < cells; i++) solution[i] = rand() < GEN_DENSITY ? 1 : 0;

    let { rowClues, colClues } = deriveClues(solution, size);
    let res = propagate(size, rowClues, colClues, blank);

    // Repair loop: while line logic stalls, flip a random cell the solver
    // couldn't determine — that region is where the ambiguity lives — and
    // re-verify. Restart from a fresh grid if it won't converge.
    for (let repair = 0; !res.solved && repair <= maxRepairs; repair++) {
      const open = [];
      for (let i = 0; i < cells; i++) if (res.board[i] === 0) open.push(i);
      if (!open.length) break; // contradiction can't happen from blank, but be safe
      const flip = open[(rand() * open.length) | 0];
      solution[flip] ^= 1;
      const r = (flip / size) | 0;
      const c = flip % size;
      rowClues[r] = lineClues((x) => solution[r * size + x], size);
      colClues[c] = lineClues((x) => solution[x * size + c], size);
      res = propagate(size, rowClues, colClues, blank);
    }

    if (res.solved) {
      // sanity: the solver's fixpoint must reproduce the solution grid
      for (let i = 0; i < cells; i++) {
        if ((res.board[i] === FILLED) !== (solution[i] === 1)) {
          throw new Error("generator invariant violated: solver disagrees with grid");
        }
      }
      return { size, seed, solution, rowClues, colClues, attempts: attempt + 1 };
    }
  }
  throw new Error("puzzle generation failed for size " + size + ", seed " + seed);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { generate, deriveClues, lineClues, GEN_DENSITY };
}
