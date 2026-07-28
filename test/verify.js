"use strict";

/* Correctness gate for Nonograms.
   Run: node test/verify.js

   This game predates the pipeline's verify step, so this harness pins down the
   three properties everything else leans on:

     1. generate(size, seed) is DETERMINISTIC — the same pair always yields the
        same grid. Share codes and, now, the baked level table both depend on
        this: a level is stored as a seed, not as a grid.
     2. The clues match the solution — deriveClues is the only source of truth
        the player ever sees.
     3. The NO-GUESS guarantee: propagate() from a blank board reaches the full
        solution using line logic alone. That also implies uniqueness, since a
        second solution would leave the fixpoint with unknown cells.

   Exit 0 = green, exit 1 = something is broken. */

const { generate, deriveClues, lineClues } = require("../js/generator.js");
const { UNKNOWN, FILLED, propagate, solveLine, runsOfLine } = require("../js/solver.js");

let failures = 0;
let checks = 0;

function check(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    console.error("  FAIL: " + msg);
  }
}

function section(name) {
  console.log("\n" + name);
}

function eqArrays(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function eqClues(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!eqArrays(a[i], b[i])) return false;
  return true;
}

/* Deterministic spread of seeds — no Math.random(), so a failure is always
   reproducible from the printed seed. */
function seedsFor(size, count) {
  const out = [];
  let s = (size * 2654435761) >>> 0;
  for (let i = 0; i < count; i++) {
    s = (s + 0x9e3779b9) >>> 0;
    s = Math.imul(s ^ (s >>> 16), 2246822507) >>> 0;
    out.push(s >>> 0);
  }
  return out;
}

const SIZES = [5, 10, 15, 20];
/* 20x20 generation is the slow one (repair loop over 400 cells), so it gets a
   smaller sample. Bump these locally if you want a deeper sweep. */
const SAMPLES = { 5: 40, 10: 25, 15: 12, 20: 6 };

// ---------------------------------------------------------------- unit bits --

section("lineClues / runsOfLine");
check(eqArrays(lineClues((i) => [1, 1, 0, 1][i], 4), [2, 1]), "lineClues [1,1,0,1] -> [2,1]");
check(eqArrays(lineClues(() => 0, 5), [0]), "empty line -> [0]");
check(eqArrays(lineClues(() => 1, 3), [3]), "full line -> [3]");
check(eqArrays(runsOfLine([FILLED, FILLED, UNKNOWN, FILLED]), [2, 1]), "runsOfLine matches lineClues shape");

section("solveLine");
{
  // A full-width run is forced everywhere.
  const forced = solveLine(new Uint8Array(5), [5]);
  check(forced !== null && Array.from(forced).every((v) => v === FILLED), "clue [5] in width 5 fills every cell");
  // Overlap rule: a run of 4 in width 5 must cover the middle three cells.
  const overlap = solveLine(new Uint8Array(5), [4]);
  check(overlap !== null && overlap[1] === FILLED && overlap[2] === FILLED && overlap[3] === FILLED,
    "clue [4] in width 5 deduces the 3-cell overlap");
  check(overlap[0] === UNKNOWN && overlap[4] === UNKNOWN, "clue [4] leaves the ends unknown");
  // Infeasible clue is reported as a contradiction, not a silent wrong answer.
  check(solveLine(new Uint8Array(3), [4]) === null, "impossible clue returns null");
  // [2,2] needs 2+gap+2 = width 5, and at that width it is fully forced.
  const tight = solveLine(new Uint8Array(5), [2, 2]);
  check(tight !== null && eqArrays(Array.from(tight), [FILLED, FILLED, 2, FILLED, FILLED]),
    "clue [2,2] in width 5 is fully forced");
  check(solveLine(new Uint8Array(4), [2, 2]) === null, "clue [2,2] does not fit in width 4");
}

// ------------------------------------------------------------ generated set --

for (const size of SIZES) {
  section(size + "x" + size + " puzzles (" + SAMPLES[size] + " seeds)");
  const seeds = seedsFor(size, SAMPLES[size]);
  let worstRounds = 0;

  for (const seed of seeds) {
    const tag = size + "/" + seed;
    let p;
    try {
      p = generate(size, seed);
    } catch (e) {
      check(false, tag + " generate threw: " + e.message);
      continue;
    }

    // 1. determinism
    const again = generate(size, seed);
    check(eqArrays(p.solution, again.solution), tag + " solution is deterministic");
    check(eqClues(p.rowClues, again.rowClues), tag + " row clues are deterministic");
    check(eqClues(p.colClues, again.colClues), tag + " col clues are deterministic");

    // 2. clues describe the solution the player is asked to draw
    const derived = deriveClues(p.solution, size);
    check(eqClues(derived.rowClues, p.rowClues), tag + " row clues match the solution");
    check(eqClues(derived.colClues, p.colClues), tag + " col clues match the solution");

    // 3. no-guess guarantee (and therefore uniqueness)
    const res = propagate(size, p.rowClues, p.colClues, new Uint8Array(size * size));
    check(!res.contradiction, tag + " no contradiction from a blank board");
    check(res.solved, tag + " solvable by line logic alone (no guessing)");
    let matches = true;
    for (let i = 0; i < p.solution.length; i++) {
      if ((res.board[i] === FILLED) !== (p.solution[i] === 1)) matches = false;
    }
    check(matches, tag + " solver fixpoint reproduces the solution grid");

    // Non-degenerate: a puzzle that is all-empty or all-filled is technically
    // valid but not a puzzle.
    let filled = 0;
    for (let i = 0; i < p.solution.length; i++) filled += p.solution[i];
    check(filled > 0 && filled < p.solution.length, tag + " solution is neither blank nor full");

    if (typeof res.rounds === "number" && res.rounds > worstRounds) worstRounds = res.rounds;
  }

  if (worstRounds) console.log("  worst-case solver rounds: " + worstRounds);
}

// ------------------------------------------------------------ share codes ----

section("share codes");
{
  const { encodePuzzleCode, decodePuzzleCode } = require("../js/rng.js");
  for (const size of SIZES) {
    for (const seed of seedsFor(size, 5)) {
      const dec = decodePuzzleCode(encodePuzzleCode(size, seed));
      check(dec && dec.size === size && dec.seed === seed, size + "/" + seed + " code round-trips");
    }
  }
  check(decodePuzzleCode("7-abc") === null, "rejects an unsupported size");
  check(decodePuzzleCode("garbage") === null, "rejects malformed input");
}

// ----------------------------------------------------------- level table ----

section("baked level table");
{
  const { NONO_TIERS, NONO_LEVELS } = require("../js/levels.js");
  const { difficultyOf } = require("../js/solver.js");

  check(NONO_TIERS.length > 0, "tiers are defined");

  for (const tier of NONO_TIERS) {
    const rows = NONO_LEVELS[tier.key];
    check(!!rows, tier.key + " has a level list");
    if (!rows) continue;
    check(rows.length === tier.levels, tier.key + " has exactly " + tier.levels + " levels");

    let prevGrade = -1;
    let rampOk = true;
    const seen = new Set();

    /* Every level is spot-checked at the ends and sampled in between —
       regenerating all 200 on every test run costs more than it proves, since
       determinism itself is already covered above. */
    const sample = [0, 1, Math.floor(rows.length / 2), rows.length - 2, rows.length - 1];

    for (let i = 0; i < rows.length; i++) {
      const [seed, grade, par] = rows[i];
      check(Number.isInteger(seed) && seed >= 0, tier.key + " L" + (i + 1) + " has an integer seed");
      check(par > 0, tier.key + " L" + (i + 1) + " has a par time");
      check(grade >= 0 && grade <= 1, tier.key + " L" + (i + 1) + " grade is in range");
      if (grade < prevGrade - 1e-9) rampOk = false;
      prevGrade = grade;
      seen.add(seed);
    }

    check(rampOk, tier.key + " difficulty ramps monotonically from level 1 to " + rows.length);
    check(seen.size === rows.length, tier.key + " every level uses a distinct seed");

    for (const i of sample) {
      const [seed, grade, par] = rows[i];
      const tag = tier.key + " L" + (i + 1);
      const p = generate(tier.size, seed);
      const res = propagate(tier.size, p.rowClues, p.colClues, new Uint8Array(tier.size * tier.size));
      check(res.solved && !res.contradiction, tag + " regenerates as a no-guess puzzle");

      const d = difficultyOf(tier.size, p.rowClues, p.colClues);
      check(d !== null && Math.abs(d.score - grade) < 0.0011, tag + " regenerates at its recorded grade");

      // Par must be reachable: it is meant to be forgiving, not a speedrun.
      check(par >= 30000, tag + " par is at least 30s");
      check(par <= tier.size * tier.size * 5000, tag + " par is not absurdly long");
    }

    // The whole point of the ramp: late levels must be harder than early ones.
    check(rows[rows.length - 1][1] > rows[0][1], tier.key + " the last level is harder than the first");
    check(rows[rows.length - 1][2] > rows[0][2], tier.key + " and its par is correspondingly longer");
  }

  // Tiers must actually differ from each other, or the ladder is cosmetic.
  const s5 = NONO_LEVELS.s5[NONO_LEVELS.s5.length - 1][2];
  const s20 = NONO_LEVELS.s20[0][2];
  check(s20 > s5, "the easiest 20x20 gets more time than the hardest 5x5");
}

// ------------------------------------------------------------------ report --

console.log("\n" + (failures ? "FAILED" : "OK") + " — " + (checks - failures) + "/" + checks + " checks passed");
process.exit(failures ? 1 : 0);
