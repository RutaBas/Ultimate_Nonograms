"use strict";

/* Nonogram line solver + constraint-propagation engine.
   Pure logic, no DOM — also loaded by the headless Node tests.

   Cell states: 0 = unknown, 1 = filled, 2 = known-empty. */

/* var (not const): other classic scripts hoist `var FILLED` etc. for their
   Node require() branch, and var cannot redeclare a global const. */
var UNKNOWN = 0;
var FILLED = 1;
var EMPTY = 2;

/* Run lengths of filled cells in a line, e.g. [1,1,0,1] -> [2,1]. */
function runsOfLine(cells) {
  const runs = [];
  let cur = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === FILLED) cur++;
    else if (cur > 0) {
      runs.push(cur);
      cur = 0;
    }
  }
  if (cur > 0) runs.push(cur);
  return runs;
}

/* Deduce everything that must hold in one line.

   Given the line's current state and its clue, considers every arrangement
   of the clue's runs consistent with the known cells. Cells filled in all
   arrangements are deduced FILLED; cells empty in all arrangements are
   deduced EMPTY. Returns a new array with the deductions applied, or null
   if no arrangement exists (contradiction).

   Uses two feasibility DP tables:
     pre[i][j]  = cells[0..i) can realize clues[0..j)
     suf[i][j]  = cells[i..n) can realize clues[j..k)
   A run j starting at s is feasible iff its left context, its own span, and
   its right context are all feasible; cells covered by at least one feasible
   run can be filled, cells with pre[i][j] && suf[i+1][j] for some j can be
   empty. */
function solveLine(cells, clues) {
  const n = cells.length;
  const cl = clues.length === 1 && clues[0] === 0 ? [] : clues;
  const k = cl.length;

  // nextEmpty[i]: first index >= i with cells[x] === EMPTY, else n.
  const nextEmpty = new Int32Array(n + 1);
  nextEmpty[n] = n;
  for (let i = n - 1; i >= 0; i--) {
    nextEmpty[i] = cells[i] === EMPTY ? i : nextEmpty[i + 1];
  }

  const W = k + 1;
  const pre = new Uint8Array((n + 1) * W);
  const suf = new Uint8Array((n + 1) * W);

  // suffix table
  suf[n * W + k] = 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = k; j >= 0; j--) {
      let ok = 0;
      if (cells[i] !== FILLED && suf[(i + 1) * W + j]) ok = 1;
      if (!ok && j < k) {
        const len = cl[j];
        if (i + len <= n && nextEmpty[i] >= i + len) {
          if (i + len === n) ok = suf[n * W + j + 1];
          else if (cells[i + len] !== FILLED) ok = suf[(i + len + 1) * W + j + 1];
        }
      }
      suf[i * W + j] = ok;
    }
  }
  if (!suf[0]) return null; // whole line infeasible

  // prefix table
  pre[0] = 1;
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j <= k; j++) {
      let ok = 0;
      if (cells[i - 1] !== FILLED && pre[(i - 1) * W + j]) ok = 1;
      if (!ok && j > 0) {
        const len = cl[j - 1];
        const s = i - len;
        if (s >= 0 && nextEmpty[s] >= i) {
          if (s === 0) ok = j === 1 ? 1 : 0;
          else if (cells[s - 1] !== FILLED) ok = pre[(s - 1) * W + j - 1];
        }
      }
      pre[i * W + j] = ok;
    }
  }

  // canFill via difference array over feasible run placements
  const canFillDiff = new Int32Array(n + 1);
  for (let j = 0; j < k; j++) {
    const len = cl[j];
    for (let s = 0; s + len <= n; s++) {
      if (nextEmpty[s] < s + len) continue;
      let left;
      if (s === 0) left = j === 0 ? 1 : 0;
      else left = cells[s - 1] !== FILLED ? pre[(s - 1) * W + j] : 0;
      if (!left) continue;
      let right;
      if (s + len === n) right = suf[n * W + j + 1];
      else right = cells[s + len] !== FILLED ? suf[(s + len + 1) * W + j + 1] : 0;
      if (!right) continue;
      canFillDiff[s]++;
      canFillDiff[s + len]--;
    }
  }

  const out = new Uint8Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += canFillDiff[i];
    const canFill = acc > 0;
    let canEmpty = false;
    if (cells[i] !== FILLED) {
      for (let j = 0; j <= k; j++) {
        if (pre[i * W + j] && suf[(i + 1) * W + j]) {
          canEmpty = true;
          break;
        }
      }
    }
    if (cells[i] !== UNKNOWN) {
      out[i] = cells[i];
    } else if (canFill && !canEmpty) {
      out[i] = FILLED;
    } else if (canEmpty && !canFill) {
      out[i] = EMPTY;
    } else if (!canFill && !canEmpty) {
      return null;
    } else {
      out[i] = UNKNOWN;
    }
  }
  return out;
}

/* Run solveLine over every row/column to a fixpoint (worklist algorithm).
   `board` is a Uint8Array(size*size) of cell states; it is not mutated.
   Returns { board, solved, contradiction }, plus difficulty instrumentation:

     rounds        how many full row+column sweeps were needed
     firstPassOpen how many cells were still unknown after the FIRST sweep
     lineSolves    total solveLine calls

   Those last two are the difficulty signal. A puzzle that falls out in one
   sweep is one where every clue is locally forced — easy. A puzzle needing
   many rounds is one where each deduction only unlocks the next, which is
   what actually makes a nonogram feel hard. The par times in the level table
   are derived from these, so "3 stars = under par" tracks real difficulty
   rather than just grid size.

   Purely additive: existing callers read .board/.solved/.contradiction and are
   unaffected. */
function propagate(size, rowClues, colClues, board) {
  const b = Uint8Array.from(board);
  const dirtyRow = new Uint8Array(size).fill(1);
  const dirtyCol = new Uint8Array(size).fill(1);
  const line = new Uint8Array(size);
  let pending = true;
  let rounds = 0;
  let lineSolves = 0;
  let firstPassOpen = -1;

  while (pending) {
    pending = false;
    rounds++;
    for (let r = 0; r < size; r++) {
      if (!dirtyRow[r]) continue;
      dirtyRow[r] = 0;
      for (let c = 0; c < size; c++) line[c] = b[r * size + c];
      lineSolves++;
      const res = solveLine(line, rowClues[r]);
      if (res === null) {
        return { board: b, solved: false, contradiction: true, rounds, lineSolves, firstPassOpen };
      }
      for (let c = 0; c < size; c++) {
        if (res[c] !== b[r * size + c]) {
          b[r * size + c] = res[c];
          if (!dirtyCol[c]) {
            dirtyCol[c] = 1;
            pending = true;
          }
        }
      }
    }
    for (let c = 0; c < size; c++) {
      if (!dirtyCol[c]) continue;
      dirtyCol[c] = 0;
      for (let r = 0; r < size; r++) line[r] = b[r * size + c];
      lineSolves++;
      const res = solveLine(line, colClues[c]);
      if (res === null) {
        return { board: b, solved: false, contradiction: true, rounds, lineSolves, firstPassOpen };
      }
      for (let r = 0; r < size; r++) {
        if (res[r] !== b[r * size + c]) {
          b[r * size + c] = res[r];
          if (!dirtyRow[r]) {
            dirtyRow[r] = 1;
            pending = true;
          }
        }
      }
    }

    if (firstPassOpen < 0) {
      firstPassOpen = 0;
      for (let i = 0; i < b.length; i++) if (b[i] === UNKNOWN) firstPassOpen++;
    }
  }

  let solved = true;
  for (let i = 0; i < b.length; i++) {
    if (b[i] === UNKNOWN) {
      solved = false;
      break;
    }
  }
  return {
    board: b, solved, contradiction: false,
    rounds, lineSolves, firstPassOpen: firstPassOpen < 0 ? 0 : firstPassOpen
  };
}

/* Difficulty score for a solved puzzle, from the solver's own effort.

   Two independent signals, normalised so they are comparable across sizes:
     openShare  — fraction of the grid still unknown after one sweep. Low means
                  the clues mostly force themselves; high means the player has
                  to hold several partial deductions at once.
     depth      — extra rounds beyond the first. Each one is a step the player
                  can only take after finishing the previous one.

   Returns 0..1. Weighted toward openShare because "how much is forced up
   front" is what a player feels in the opening minute, which is where a
   puzzle either flows or stalls. */
function difficultyOf(size, rowClues, colClues) {
  const res = propagate(size, rowClues, colClues, new Uint8Array(size * size));
  if (!res.solved) return null;
  const openShare = res.firstPassOpen / (size * size);
  const depth = Math.min(1, Math.max(0, res.rounds - 1) / 6);
  const score = Math.min(1, 0.65 * openShare + 0.35 * depth);
  return { score, rounds: res.rounds, firstPassOpen: res.firstPassOpen, openShare, lineSolves: res.lineSolves };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { UNKNOWN, FILLED, EMPTY, runsOfLine, solveLine, propagate, difficultyOf };
}
